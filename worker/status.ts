// The public status page. The site sits behind a login, so a watcher can't ask
// it directly; this tiny Worker passes on /api/health and nothing else. It takes
// no input from the visitor: no path, header, cookie or body goes through.
interface StatusEnv {
  SITE: Fetcher
}

let last: { at: number; status: number; body: string } | null = null

export default {
  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 })
    if (!last || Date.now() - last.at > 30_000) {
      try {
        const r = await env.SITE.fetch('https://site/api/health')
        last = { at: Date.now(), status: r.status === 200 ? 200 : 503, body: await r.text() }
      } catch (e) {
        console.error('site did not answer:', e)
        last = { at: Date.now(), status: 503, body: 'the site did not answer' }
      }
    }
    return new Response(last.body, { status: last.status, headers: { 'cache-control': 'no-store' } })
  },
} satisfies ExportedHandler<StatusEnv>
