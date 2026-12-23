// What home marks as learning or mastered, worked out from recorded results and nothing else
// (ADR 0001: code decides). Nothing is ever locked; this only describes.
import type { History, Stat } from './history'
import type { Line } from './pgn'
import type { Skill } from './skills'
import { buildDeck } from './traps'

export type State = 'new' | 'learning' | 'mastered'

export const RECENT = 10 // practice results remembered per skill
export const NEED = 8 // results wanted before "mastered", unless the skill says less
export const STRONG = 0.8 // share of them right first time
export const COVER = 0.8 // openings: share of the lines or cards met at least once

export interface Progress {
  state: State
  lesson: boolean
  todo: string // what is left, in words; empty once mastered
}

export function recordSkill(h: History, id: string, good: boolean): void {
  const s = (h.skills[id] ??= { last: [] })
  s.last = [...s.last, good ? 1 : 0].slice(-RECENT)
}

export function finishLesson(h: History, id: string): void {
  const s = (h.skills[id] ??= { last: [] })
  s.lesson ??= new Date().toISOString()
}

function overItems(keys: string[], rec: Record<string, Stat>) {
  const met = keys.map((k) => rec[k]).filter((s): s is Stat => !!s && s.seen > 0)
  const seen = met.reduce((n, s) => n + s.seen, 0)
  const missed = met.reduce((n, s) => n + s.missed, 0)
  return { met: met.length, of: keys.length, rate: seen ? (seen - missed) / seen : 0 }
}

export function progress(skill: Skill, h: History, lines: Line[], traps: Line[], hasLesson: boolean): Progress {
  const rec = h.skills[skill.id]
  const lesson = !!rec?.lesson
  const todo: string[] = []
  let started = lesson
  if (hasLesson && !lesson) todo.push('finish the lesson')

  if (skill.system || skill.traps) {
    const [keys, stats, noun] = skill.system
      ? [lines.filter((l) => l.system === skill.system).map((l) => l.name), h.lines, 'lines']
      : [buildDeck(traps).map((c) => c.key), h.traps, 'cards']
    const o = overItems(keys as string[], stats as Record<string, Stat>)
    started ||= o.met > 0
    const want = Math.ceil(o.of * COVER)
    if (!o.of || o.met < want) todo.push(`meet ${Math.max(1, want - o.met)} more ${noun}`)
    else if (o.rate < STRONG) todo.push(`get ${Math.round(STRONG * 100)}% of your ${noun} right`)
  } else {
    const last = rec?.last ?? []
    started ||= last.length > 0
    const need = skill.need ?? NEED
    const right = last.reduce((n: number, x) => n + x, 0)
    if (last.length < need) todo.push(`practise ${need - last.length} more`)
    else if (right / last.length < STRONG) todo.push(`get ${Math.round(STRONG * 100)}% of your last ${last.length} right`)
  }

  // A skill whose lesson isn't written yet can be practised but not mastered.
  if (!hasLesson && !todo.length) todo.push('lesson still to come')
  return { state: todo.length ? (started ? 'learning' : 'new') : 'mastered', lesson, todo: todo.join(', then ') }
}

// The coach's suggestion when his games raise nothing urgent: finish what he
// started, else begin the first untouched skill in teaching order.
export const ORDER = [
  'lone-king', 'back-rank', 'forcing', 'loose', 'first-ten', 'italian', 'bad-openings', 'caro-kann', 'slav',
  'fork', 'pin', 'defender', 'pawn-cover', 'discovered', 'deflection', 'king-pawn', 'trade', 'attack', 'defend',
  'outposts', 'active', 'structure', 'rook-endings', 'masters',
]

export function nextSkill(states: Record<string, Progress>, available: (id: string) => boolean): string | null {
  const open = ORDER.filter((id) => available(id) && states[id]?.state !== 'mastered')
  return open.find((id) => states[id]?.state === 'learning') ?? open[0] ?? null
}
