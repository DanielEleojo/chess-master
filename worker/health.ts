// Is the site working? A timer runs the checks (one of them is a paid AI call)
// and saves the result; GET /api/health only reads it, so asking is free.
// .github/workflows/watch.yml asks every 6 hours, and GitHub emails on a failure.
import { accessKeysUp } from './auth'

export const HEALTH_CRON = '30 */6 * * *' // also in wrangler.jsonc's triggers

const HOUR = 3600_000
const STALE = 13 * HOUR // two missed runs: the timer itself has stopped
const RECENT = 7 * HOUR // a bit over the gap between two looks, so none slips by
const REPORT = 'health/report'
const ERROR = 'health/error'

interface Report {
  at: number
  problems: string[]
}

export type AskCoach = (env: Env, prompt: string) => Promise<string>

// Problems are fixed phrases: the page that shows them is public, so details
// (which can name an account) go to the log instead.
export async function runChecks(env: Env, askCoach: AskCoach): Promise<Report> {
  const checks: [string, () => Promise<boolean>][] = [
    ['the coach gives no reply', async () => !!(await askCoach(env, 'Reply with the single word: ready')).trim()],
    ['the login keys cannot be read, so nobody can sign in', () => accessKeysUp(env)],
  ]
  const failed = await Promise.all(
    checks.map(async ([problem, check]) => {
      for (let attempt = 1; attempt <= 2; attempt++) {
        // one blip is not worth an email
        try {
          if (await check()) return null
          console.error('health check failed:', problem)
        } catch (e) {
          console.error('health check failed:', problem, e)
        }
      }
      return problem
    }),
  )
  const report = { at: Date.now(), problems: failed.filter((p) => p !== null) }
  await env.DATA.put(REPORT, JSON.stringify(report))
  return report
}

// Remembers that something broke between checks. At most one write per 10
// minutes, so a failure loop can't use up the day's KV writes.
let noted = 0
export async function noteError(env: Env, problem: 'a request crashed' | 'a reminder failed to send'): Promise<void> {
  if (Date.now() - noted < HOUR / 6) return
  noted = Date.now()
  await env.DATA.put(ERROR, JSON.stringify({ at: noted, problem }), { expirationTtl: 86400 }).catch((e) =>
    console.error('could not note an error:', e),
  )
}

export async function healthRoute(env: Env): Promise<Response> {
  const problems: string[] = []
  let checked: string | null = null
  try {
    const [report, error] = await Promise.all([
      env.DATA.get<Report>(REPORT, 'json'),
      env.DATA.get<{ at: number; problem: string }>(ERROR, 'json'),
    ])
    if (!report) problems.push('the checks have not run yet')
    else {
      checked = new Date(report.at).toISOString()
      problems.push(...report.problems)
      if (Date.now() - report.at > STALE) problems.push('the checks have stopped running')
    }
    if (error && Date.now() - error.at < RECENT) problems.push(`${error.problem} at ${new Date(error.at).toISOString()}`)
  } catch (e) {
    console.error('health: storage failed:', e)
    problems.push('saved data cannot be read')
  }
  return Response.json(
    { ok: !problems.length, problems, checked },
    { status: problems.length ? 503 : 200, headers: { 'cache-control': 'no-store' } },
  )
}
