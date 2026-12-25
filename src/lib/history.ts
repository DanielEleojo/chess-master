// Drill history — data/drill-history.json via the vite data middleware (ticket 004).

export interface Stat {
  seen: number
  missed: number
}

export interface SessionLog {
  mode: 'lines' | 'traps' | 'puzzles' | 'lesson' | 'playout' | 'playline'
  at: string
  lines?: number
  moves?: number
  ok?: number
  bestStreak?: number
  cards?: number
  good?: number
}

export interface SkillRec {
  lesson?: string // when the lesson was first finished
  last: number[] // recent first-try results, 1 or 0, newest last
}

export interface History {
  lines: Record<string, Stat>
  traps: Record<string, Stat>
  puzzles: Record<string, Stat> // tactics cards (013), lichess and his own alike
  skills: Record<string, SkillRec> // results for each idea, by skill id
  sessions: SessionLog[]
}

export const emptyHistory = (): History => ({ lines: {}, traps: {}, puzzles: {}, skills: {}, sessions: [] })

export async function loadHistory(): Promise<History> {
  try {
    const r = await fetch('/api/data/drill-history')
    if (!r.ok) return emptyHistory()
    return { ...emptyHistory(), ...(await r.json()) }
  } catch {
    return emptyHistory()
  }
}

export function saveHistory(h: History): void {
  void fetch('/api/data/drill-history', { method: 'PUT', body: JSON.stringify(h, null, 1) })
}

export function bump(rec: Record<string, Stat>, key: string, missed: boolean): void {
  const s = (rec[key] ??= { seen: 0, missed: 0 })
  // ponytail: grace first attempt (ticket 012) — a first-ever miss isn't recorded; hits always count
  if (missed && s.seen > 0) s.missed++
  s.seen++
}

// Weakest first: most-missed, then least-seen; shuffle breaks ties.
export function byWeakness<T>(items: T[], keyOf: (t: T) => string, rec: Record<string, Stat>): T[] {
  const stat = (t: T) => rec[keyOf(t)] ?? { seen: 0, missed: 0 }
  return [...items]
    .sort(() => Math.random() - 0.5)
    .sort((a, b) => stat(b).missed - stat(a).missed || stat(a).seen - stat(b).seen)
}
