// Per-account chess.com username used for syncing (multi-account, ticket 039:
// each visitor — logged into Cloudflare Access or just cookied anonymously —
// gets its own isolated data).
// ponytail: prompt() instead of a settings page — add one if this needs to
// be editable later, or a second site (lichess) needs supporting.

interface Settings {
  chessUsername?: string
}

export async function resolveChessUsername(): Promise<string> {
  const r = await fetch('/api/data/settings')
  const s: Settings = r.ok ? await r.json() : {}
  if (s.chessUsername) return s.chessUsername

  const entered = window.prompt('Your chess.com username, for syncing your games:')?.trim().toLowerCase()
  if (!entered) return ''
  // awaited: a new visitor's first save opens their account, and the sync that
  // follows has to land in that same one
  await fetch('/api/data/settings', {
    method: 'PUT',
    body: JSON.stringify({ ...s, chessUsername: entered }),
  }).catch(() => {})
  return entered
}
