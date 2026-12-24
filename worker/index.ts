// Production replacement for vite.config.ts's dev-only dataApi middleware:
// same routes, same validation, KV instead of local disk so the site runs
// without the laptop. /data/puzzles.json and /data/traps.pgn are static now
// (public/data/), so only repertoire.pgn's read needs to hit the Worker too.
//
// Multi-account (ticket 039): auth.ts works out who is calling, from a verified
// Cloudflare Access login or an anonymous session. Every KV key is prefixed with
// that account's id, which the browser never sees or chooses.

import starter from '../data/repertoire.pgn' // the repo's lines, for accounts with none of their own yet
import { identify, endSession, isAccount, startSession, type Caller } from './auth'
import { HEALTH_CRON, healthRoute, noteError, runChecks } from './health'
import { isPushService, sendPush, type PushSubscription } from './push'

const NAME_RE = /^(archives\/)?[\w-]+$/

// Coach voice (ticket 017 / ADR 0001) moved here from a direct browser->local
// -Ollama call: that only worked when the browser and Ollama shared a machine,
// which broke once the site left Daniel's laptop. Workers AI is reachable
// from anywhere the deployed site is. GET is a cheap liveness ping for the
// selftest — it doesn't spend an inference call.
const COACH_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct'

const PROMPT_MAX = 4000 // characters; the app's own prompts run to about 1,500

async function askCoach(env: Env, prompt: string): Promise<string> {
  const out = (await env.AI.run(COACH_MODEL, {
    messages: [{ role: 'user', content: prompt }],
    max_tokens: 200,
    temperature: 0.6,
  })) as { response?: string }
  return out.response ?? ''
}

async function coachRoute(caller: Caller | null, request: Request, env: Env): Promise<Response> {
  if (request.method === 'GET') return Response.json({ ok: true })
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  // every call costs money: a login first, then a per-person limit
  if (!caller?.signedIn) return new Response('sign in to use the coach', { status: 401 })
  const text = await readBody(request, PROMPT_MAX * 6) // JSON can escape one character as six
  const prompt = text === null ? null : (parseJson(text) as { prompt?: unknown } | null | undefined)?.prompt
  if (typeof prompt !== 'string' || !prompt || prompt.length > PROMPT_MAX) return new Response('bad request', { status: 400 })
  if (!(await env.COACH_LIMIT.limit({ key: caller.uid })).success)
    return new Response('too many coach requests, try again in a minute', { status: 429, headers: { 'Retry-After': '60' } })
  try {
    return Response.json({ response: await askCoach(env, prompt) })
  } catch (e) {
    console.error('coach failed:', e)
    return new Response(null, { status: 502 })
  }
}

// Reads a body without ever holding more than `max` bytes; null = too big.
const BODY_MAX = 10 * 1024 * 1024 // his busiest month of games is about 1 MB
async function readBody(request: Request, max = BODY_MAX): Promise<string | null> {
  if (!request.body) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    if ((size += chunk.byteLength) > max) return null
    chunks.push(chunk)
  }
  return new Blob(chunks as unknown as ArrayBuffer[]).text()
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

async function dataRoute(caller: Caller | null, name: string, request: Request, env: Env): Promise<Response> {
  if (!caller) // nothing saved yet
    return name === 'archives' ? Response.json([]) : Response.json({}, { status: 404 })
  const prefix = `${caller.uid}/`
  if (name === 'archives' && request.method === 'GET') {
    const list = await env.DATA.list({ prefix: `${prefix}archives/` })
    const months = list.keys.map((k) => k.name.slice(`${prefix}archives/`.length)).sort()
    return Response.json(months)
  }
  if (!NAME_RE.test(name)) return new Response('bad name', { status: 400 })
  const key = prefix + name

  if (request.method === 'GET') {
    const value = await env.DATA.get(key)
    return new Response(value ?? '{}', {
      status: value === null ? 404 : 200,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    })
  }
  if (request.method === 'PUT') {
    const body = await readBody(request)
    if (body === null) return new Response('too big', { status: 413 })
    if (parseJson(body) === undefined) return new Response('not json', { status: 400 })
    await env.DATA.put(key, body)
    return new Response('ok')
  }
  return new Response(null, { status: 405 })
}

// Ticket 026: same signal as recommend.ts's INACTIVITY_DAYS rung, duplicated
// rather than imported — worker/ and src/ are separate bundles (COACH_MODEL
// above mirrors src/lib/coach.ts's MODEL the same way).
const PUSH_INACTIVITY_DAYS = 5

async function pushAccount(uid: string, env: Env): Promise<void> {
  const sub = await env.DATA.get<PushSubscription>(`${uid}/push-subscription`, 'json')
  if (!sub || !isPushService(sub.endpoint)) return
  const history = await env.DATA.get<{ sessions?: { at: string }[] }>(`${uid}/drill-history`, 'json')
  const last = history?.sessions?.at(-1)
  if (!last) return
  const days = Math.floor((Date.now() - new Date(last.at).getTime()) / 86400000)
  if (days < PUSH_INACTIVITY_DAYS) return

  const state = await env.DATA.get<{ lastPushAt?: string }>(`${uid}/push-state`, 'json')
  if (state?.lastPushAt && state.lastPushAt > last.at) return // already pushed for this quiet streak

  const res = await sendPush(
    sub,
    `${days} days since your last session — your coach has a pick ready.`,
    { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateJwk: JSON.parse(env.VAPID_PRIVATE_JWK) },
  )
  if (res.ok) {
    await env.DATA.put(`${uid}/push-state`, JSON.stringify({ lastPushAt: new Date().toISOString() }))
  } else if (res.status === 404 || res.status === 410) {
    await env.DATA.delete(`${uid}/push-subscription`) // gone or unsubscribed at the browser end
  }
}

// Every route above already scopes data by a uid prefix; the cron just has to discover which prefixes exist. One list() call
// over the whole namespace is fine at this account count — revisit with a
// maintained account-index key if that ever stops being true.
async function listAccounts(env: Env): Promise<string[]> {
  const uids = new Set<string>()
  let cursor: string | undefined
  for (;;) {
    const page = await env.DATA.list({ cursor })
    for (const k of page.keys) {
      const slash = k.name.indexOf('/')
      if (slash > 0 && isAccount(k.name.slice(0, slash))) uids.add(k.name.slice(0, slash))
    }
    if (page.list_complete) break
    cursor = page.cursor
  }
  return [...uids]
}

async function route(caller: Caller | null, pathname: string, request: Request, env: Env): Promise<Response> {
  if (pathname === '/data/repertoire.pgn') {
    if (request.method !== 'GET') return new Response(null, { status: 405 })
    const pgn = caller && (await env.DATA.get(`${caller.uid}/repertoire.pgn`))
    return new Response(pgn ?? starter, { headers: { 'content-type': 'application/x-chess-pgn' } })
  }

  if (pathname === '/api/repertoire') {
    if (request.method !== 'PUT' || !caller) return new Response(null, { status: 405 })
    const body = await readBody(request)
    if (body === null) return new Response('too big', { status: 413 })
    if (!body.includes('[Event ')) return new Response('not pgn', { status: 400 })
    await env.DATA.put(`${caller.uid}/repertoire.pgn`, body)
    return new Response('ok')
  }

  if (pathname.startsWith('/api/data/')) {
    return dataRoute(caller, pathname.slice('/api/data/'.length), request, env)
  }

  if (pathname === '/api/coach') {
    return coachRoute(caller, request, env)
  }

  return env.ASSETS.fetch(request)
}

// A missing setting stops everything and names itself, rather than quietly
// running without a login check or a limit. ACCESS_TEAM may be '' (no login).
function missingConfig(env: Env): string[] {
  const missing = (['DATA', 'AI', 'ASSETS', 'COACH_LIMIT', 'VAPID_SUBJECT', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_JWK'] as const)
    .filter((k) => !env[k]) as string[]
  if (typeof env.ACCESS_TEAM !== 'string') missing.push('ACCESS_TEAM')
  else if (env.ACCESS_TEAM && !env.ACCESS_AUD) missing.push('ACCESS_AUD')
  return missing
}

async function handle(request: Request, env: Env): Promise<Response> {
  const missing = missingConfig(env)
  if (missing.length) {
    console.error('missing configuration:', missing.join(', '))
    return new Response(`missing configuration: ${missing.join(', ')}`, { status: 500 })
  }
  const url = new URL(request.url)
  const writes = request.method !== 'GET' && request.method !== 'HEAD'
  // No CORS headers are ever sent, so other sites can't read anything; this stops
  // them sending writes with a visitor's cookies attached as well.
  if (writes && request.headers.get('Origin') !== url.origin) return new Response('wrong origin', { status: 403 })

  if (url.pathname === '/api/health' && !writes) return healthRoute(env)

  if (url.pathname === '/api/session') {
    if (request.method !== 'DELETE') return new Response(null, { status: 405 })
    return new Response('signed out', { headers: { 'Set-Cookie': await endSession(request, env) } })
  }

  let { caller, refused, setCookie } = await identify(request, env)
  if (refused) return new Response('sign in again', { status: 401 })
  const saves = request.method === 'PUT' && /^\/api\/(data\/|repertoire$)/.test(url.pathname)
  if (!caller && saves) ({ caller, setCookie } = await startSession(env))

  const response = await route(caller, url.pathname, request, env)
  if (!setCookie) return response
  // ASSETS.fetch()'s response is immutable — rebuild it to attach the cookie.
  const withCookie = new Response(response.body, response)
  withCookie.headers.append('Set-Cookie', setCookie)
  return withCookie
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env)
    } catch (e) {
      console.error('request failed:', e)
      if (env.DATA) await noteError(env, 'a request crashed')
      return new Response('server error', { status: 500 })
    }
  },

  // Two timers: the health checks, and the daily reminder (ticket 026), which fires once per account the first day it
  // crosses PUSH_INACTIVITY_DAYS quiet, never repeats until a new session resets it.
  async scheduled(event, env) {
    const missing = missingConfig(env)
    if (missing.length) throw new Error(`missing configuration: ${missing.join(', ')}`)
    if (event.cron === HEALTH_CRON) return void (await runChecks(env, askCoach))
    for (const uid of await listAccounts(env)) {
      await pushAccount(uid, env).catch((e) => {
        console.error('push failed:', e)
        return noteError(env, 'a reminder failed to send')
      })
    }
  },
} satisfies ExportedHandler<Env>
