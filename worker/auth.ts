// Who is calling. An account is reached in exactly two ways:
//   1. a Cloudflare Access login, proved by its signed token — never by the
//      plain email header, which anyone reaching the Worker directly can type;
//   2. an anonymous session: a random token in an httpOnly cookie, whose hash is
//      looked up in KV. The cookie carries no account id, so there is nothing
//      to guess or swap for someone else's.
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose'

export interface Caller {
  uid: string
  signedIn: boolean // a real login, not an anonymous session
}

const COOKIE = '__Host-session'
const SESSION_TTL = 180 * 86400 // seconds without a visit before a session ends
const RENEW_AFTER = 30 * 86400 // how stale a session gets before a visit extends it
const SESSION_PREFIX = 'session/'

interface Session {
  uid: string
  renewed: number // seconds
}

const now = () => Math.floor(Date.now() / 1000)
const cookieHeader = (token: string, age: number) =>
  `${COOKIE}=${token}; Path=/; Max-Age=${age}; SameSite=Lax; Secure; HttpOnly`

async function sessionKey(token: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return SESSION_PREFIX + [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function sessionToken(request: Request): string | null {
  const cookies = request.headers.get('Cookie') ?? ''
  return cookies.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})(?:;|$)`))?.[1] ?? null
}

// Access rotates its keys; jose caches them and refetches when a new one appears.
const keySets = new Map<string, JWTVerifyGetKey>()
function accessKeys(team: string): JWTVerifyGetKey {
  let keys = keySets.get(team)
  if (!keys) keySets.set(team, (keys = createRemoteJWKSet(new URL(`${team}/cdn-cgi/access/certs`))))
  return keys
}

// For the health check: can this team's login keys be fetched right now?
export async function accessKeysUp(env: Env): Promise<boolean> {
  if (!env.ACCESS_TEAM) return true // running without a login
  const r = await fetch(`${env.ACCESS_TEAM}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(10_000) })
  return r.ok && !!((await r.json()) as { keys?: unknown[] }).keys?.length
}

// 'bad' = a token came but isn't good. That is refused outright: quietly
// handing over an empty anonymous account would look like lost data.
async function accessEmail(request: Request, env: Env): Promise<string | null | 'bad'> {
  const token = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!token || !env.ACCESS_TEAM) return null
  try {
    const { payload } = await jwtVerify(token, accessKeys(env.ACCESS_TEAM), {
      issuer: env.ACCESS_TEAM,
      audience: env.ACCESS_AUD,
      algorithms: ['RS256'],
      requiredClaims: ['exp'],
    })
    return typeof payload.email === 'string' && payload.email.includes('@') ? payload.email.toLowerCase() : 'bad'
  } catch (e) {
    console.error('access token refused:', e instanceof errors.JOSEError ? e.code : e)
    return 'bad'
  }
}

export interface Identity {
  caller: Caller | null // null = a new visitor with nothing saved
  refused?: boolean
  setCookie?: string
}

export async function identify(request: Request, env: Env): Promise<Identity> {
  const email = await accessEmail(request, env)
  if (email === 'bad') return { caller: null, refused: true }
  if (email) return { caller: { uid: email, signedIn: true } }

  const token = sessionToken(request)
  if (!token) return { caller: null }
  const key = await sessionKey(token)
  const session = await env.DATA.get<Session>(key, 'json')
  if (!session) return { caller: null } // expired or revoked
  const caller = { uid: session.uid, signedIn: false }
  if (now() - session.renewed < RENEW_AFTER) return { caller }
  await saveSession(env, key, session.uid)
  return { caller, setCookie: cookieHeader(token, SESSION_TTL) }
}

const saveSession = (env: Env, key: string, uid: string) =>
  env.DATA.put(key, JSON.stringify({ uid, renewed: now() } satisfies Session), { expirationTtl: SESSION_TTL })

// Called on a visitor's first save, not their first look: the page's opening
// requests run in parallel and would each have made an account of their own.
export async function startSession(env: Env): Promise<Required<Pick<Identity, 'setCookie'>> & { caller: Caller }> {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')
  const uid = crypto.randomUUID()
  await saveSession(env, await sessionKey(token), uid)
  return { caller: { uid, signedIn: false }, setCookie: cookieHeader(token, SESSION_TTL) }
}

// Ends the session on the server too, so a copied cookie stops working.
export async function endSession(request: Request, env: Env): Promise<string> {
  const token = sessionToken(request)
  if (token) await env.DATA.delete(await sessionKey(token))
  return cookieHeader('', 0)
}

// Top-level KV names that belong to the server, not to a person.
export const isAccount = (prefix: string) => prefix !== 'session' && prefix !== 'health'
