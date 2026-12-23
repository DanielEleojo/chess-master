// Attacks the deployed server's own code: the real Worker, bundled as it ships,
// against an in-memory KV and a stand-in Access login that signs its own tokens.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

let failing = 0
let checks = 0
const ok = (name: string, pass: boolean) => {
  checks++
  if (!pass) failing++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}`)
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-worker-'))
const out = path.join(dir, 'worker.mjs')
await build({ entryPoints: ['worker/index.ts'], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', loader: { '.pgn': 'text' }, outfile: out, logLevel: 'error' })
const worker = (await import(pathToFileURL(out).href)).default

// the stand-in login
const real = await generateKeyPair('RS256')
const fake = await generateKeyPair('RS256')
const jwk = { ...(await exportJWK(real.publicKey)), kid: 'k1', alg: 'RS256' }
const certs = http.createServer((_, res) => res.end(JSON.stringify({ keys: [jwk] })))
await new Promise<void>((r) => certs.listen(0, '127.0.0.1', r))
const TEAM = `http://127.0.0.1:${(certs.address() as { port: number }).port}`
const token = (over: { email?: string; aud?: string; iss?: string; exp?: string | number; key?: CryptoKey } = {}) =>
  new SignJWT('email' in over && !over.email ? {} : { email: over.email ?? 'Owner@Example.com' })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(over.iss ?? TEAM)
    .setAudience(over.aud ?? 'app')
    .setExpirationTime(over.exp ?? '1h')
    .sign(over.key ?? real.privateKey)

const SITE = 'https://chess.test'
const SECRET = '{"secret":"owner"}'
const kv = new Map<string, string>()
const ttls = new Map<string, number | undefined>()
const uses = new Map<string, number>()
let aiCalls = 0
const env: Record<string, unknown> = {
  DATA: {
    get: async (k: string, as?: string) => (kv.has(k) ? (as === 'json' ? JSON.parse(kv.get(k)!) : kv.get(k)) : null),
    put: async (k: string, v: string, o?: { expirationTtl?: number }) => void (kv.set(k, v), ttls.set(k, o?.expirationTtl)),
    delete: async (k: string) => void kv.delete(k),
    list: async ({ prefix = '' }: { prefix?: string }) => ({
      keys: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })),
      list_complete: true,
    }),
  },
  AI: { run: async () => (aiCalls++, { response: 'a reply' }) },
  ASSETS: { fetch: async () => new Response('page') },
  COACH_LIMIT: {
    limit: async ({ key }: { key: string }) => {
      uses.set(key, (uses.get(key) ?? 0) + 1)
      return { success: uses.get(key)! <= 20 }
    },
  },
  ACCESS_TEAM: TEAM,
  ACCESS_AUD: 'app',
  VAPID_SUBJECT: 'mailto:a@b.c',
  VAPID_PUBLIC_KEY: 'x',
  VAPID_PRIVATE_JWK: '{}',
}
type Opts = { method?: string; body?: string; jwt?: string; cookie?: string; origin?: string | null; headers?: Record<string, string> }
const call = (url: string, o: Opts = {}, e = env): Promise<Response> => {
  const headers: Record<string, string> = { ...o.headers }
  if (o.origin !== null) headers.Origin = o.origin ?? SITE
  if (o.jwt) headers['Cf-Access-Jwt-Assertion'] = o.jwt
  if (o.cookie) headers.Cookie = o.cookie
  return worker.fetch(new Request(SITE + url, { method: o.method ?? 'GET', headers, body: o.body }), e)
}
const put = (url: string, body: string, o: Opts = {}) => call(url, { ...o, method: 'PUT', body })
const ask = (o: Opts = {}, prompt = 'hello') => call('/api/coach', { ...o, method: 'POST', body: JSON.stringify({ prompt }) })
const cookieOf = (r: Response) => r.headers.get('Set-Cookie')?.split(';')[0] ?? ''

const quiet = console.error
console.error = () => {}

// logins
kv.set('owner@example.com/settings', SECRET)
const owner = await token()
ok('login: a verified token reaches its own account, whatever the letter case', (await (await call('/api/data/settings', { jwt: owner })).text()) === SECRET)
const stolen = async (o: Opts) => (await (await call('/api/data/settings', o)).text()).includes('owner')
ok('login: the plain email header opens nothing', !(await stolen({ headers: { 'Cf-Access-Authenticated-User-Email': 'owner@example.com' } })))
ok("login: an email in the old uid cookie opens nothing", !(await stolen({ cookie: 'uid=owner@example.com' })))
ok('login: an email in the session cookie opens nothing', !(await stolen({ cookie: '__Host-session=owner@example.com' })))
for (const [name, jwt] of [
  ['signed by someone else', await token({ key: fake.privateKey })],
  ['for another app', await token({ aud: 'other' })],
  ['from another team', await token({ iss: 'https://evil.cloudflareaccess.com' })],
  ['expired', await token({ exp: Math.floor(Date.now() / 1000) - 60 })],
  ['with no email', await token({ email: '' })],
  ['unsigned', `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ email: 'owner@example.com', aud: 'app', iss: TEAM, exp: 9e9 }))}.`],
  ['that is nonsense', 'x.y.z'],
] as const) {
  const r = await call('/api/data/settings', { jwt })
  ok(`login: a token ${name} is refused`, r.status === 401 && !(await r.text()).includes('owner'))
}

// anonymous sessions
const looks = await Promise.all(['/data/repertoire.pgn', '/api/data/settings', '/api/data/archives'].map((u) => call(u)))
ok('visitor: looking around saves nothing and sets no cookie', looks.every((r) => !r.headers.get('Set-Cookie')) && kv.size === 1)
ok('visitor: starts with the 22 lines', (await looks[0].text()).split('[Event ').length - 1 === 22)
ok('visitor: an empty archive list, as the app expects', (await looks[2].text()) === '[]')
const first = await put('/api/data/settings', '{"a":1}')
const cookie = cookieOf(first)
ok('session: cookie is httpOnly, Secure, SameSite and expires', /HttpOnly/.test(first.headers.get('Set-Cookie')!) && /Secure/.test(first.headers.get('Set-Cookie')!) && /SameSite=Lax/.test(first.headers.get('Set-Cookie')!) && /Max-Age=\d+/.test(first.headers.get('Set-Cookie')!))
ok('session: the visitor gets their data back', (await (await call('/api/data/settings', { cookie })).text()) === '{"a":1}')
const sessKey = [...kv.keys()].find((k) => k.startsWith('session/'))!
const uid = JSON.parse(kv.get(sessKey)!).uid as string
ok('session: the token is stored only as a hash, with an expiry', !sessKey.includes(cookie.split('=')[1]) && ttls.get(sessKey)! > 0)
ok('session: knowing an account id opens nothing', (await call('/api/data/settings', { cookie: `uid=${uid}` })).status === 404 && (await call('/api/data/settings', { cookie: `__Host-session=${uid}` })).status === 404)
const other = cookieOf(await put('/api/data/settings', '{"b":2}'))
ok('session: two visitors never share data', other !== cookie && (await (await call('/api/data/settings', { cookie: other })).text()) === '{"b":2}')
kv.set(sessKey, JSON.stringify({ uid, renewed: 0 }))
ok('session: a visit extends an ageing session', cookieOf(await call('/api/data/settings', { cookie })) === cookie && JSON.parse(kv.get(sessKey)!).renewed > 0)
await call('/api/session', { method: 'DELETE', cookie })
ok('session: signing out kills the cookie on the server', (await call('/api/data/settings', { cookie })).status === 404)

// data in
ok('data: session records cannot be read as data', (await call(`/api/data/${sessKey}`, { jwt: owner })).status === 400 && (await call('/api/data/..%2Fsession', { jwt: owner })).status === 400)
ok('data: other sites cannot write with your login', (await put('/api/data/settings', '{}', { jwt: owner, origin: 'https://evil.test' })).status === 403 && (await put('/api/data/settings', '{}', { jwt: owner, origin: null })).status === 403)
ok('data: no response invites other sites to read it', !(await call('/api/data/settings', { jwt: owner, origin: 'https://evil.test' })).headers.has('Access-Control-Allow-Origin'))
ok('data: oversized bodies are refused', (await put('/api/data/settings', `"${'x'.repeat(10 * 1024 * 1024)}"`, { jwt: owner })).status === 413)
ok('data: broken JSON is refused', (await put('/api/data/settings', '{', { jwt: owner })).status === 400)
ok('data: none of that touched the account', kv.get('owner@example.com/settings') === SECRET)

// the coach
ok('coach: no login, no reply', (await ask()).status === 401 && (await ask({ cookie: other })).status === 401)
ok('coach: a forged token gets no reply', (await ask({ jwt: await token({ key: fake.privateKey }) })).status === 401)
ok('coach: other sites cannot spend your replies', (await ask({ jwt: owner, origin: 'https://evil.test' })).status === 403)
ok('coach: an oversized prompt is refused', (await ask({ jwt: owner }, 'x'.repeat(4001))).status === 400)
ok('coach: bad input is refused, not a crash', (await call('/api/coach', { method: 'POST', body: 'null', jwt: owner })).status === 400 && (await call('/api/coach', { method: 'POST', body: '{', jwt: owner })).status === 400)
ok('coach: none of those cost anything', aiCalls === 0)
const replies = []
for (let i = 0; i < 25; i++) replies.push((await ask({ jwt: owner })).status)
ok('coach: a login gets 20 replies a minute, then 429', replies.filter((s) => s === 200).length === 20 && replies.at(-1) === 429 && aiCalls === 20)
ok("coach: one person's limit is not another's", (await ask({ jwt: await token({ email: 'friend@example.com' }) })).status === 200)

// push and setup
const fetched: string[] = []
const realFetch = globalThis.fetch
globalThis.fetch = (async (u: string | URL | Request) => (fetched.push(String(u instanceof Request ? u.url : u)), new Response())) as typeof fetch
const old = JSON.stringify({ sessions: [{ at: '2026-01-01T00:00:00Z' }] })
for (const [i, endpoint] of ['https://evil.test/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://fcm.googleapis.com:8443/x', 'nonsense'].entries()) {
  kv.set(`p${i}/push-subscription`, JSON.stringify({ endpoint, keys: { p256dh: 'a', auth: 'b' } }))
  kv.set(`p${i}/drill-history`, old)
}
await worker.scheduled({}, env)
globalThis.fetch = realFetch
ok('push: made-up addresses are never contacted', fetched.length === 0)
for (const k of ['COACH_LIMIT', 'ACCESS_TEAM', 'ACCESS_AUD', 'VAPID_PRIVATE_JWK']) {
  const r = await call('/api/data/settings', { jwt: owner }, { ...env, [k]: undefined })
  ok(`setup: a missing ${k} stops the server and names itself`, r.status === 500 && (await r.text()).includes(k))
}

console.error = quiet
certs.close()
fs.rmSync(dir, { recursive: true })
console.log(`${checks} checks, ${failing} failing`)
process.exit(failing ? 1 : 0)
