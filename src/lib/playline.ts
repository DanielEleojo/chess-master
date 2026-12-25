// "Play a line": the book answers move by move until it runs out, then the
// engine takes over. No React and no engine in here, so `npm test` reaches it.
import type { Move } from 'chess.js'
import type { BookNode } from './book'
import { byWeakness, type Stat } from './history'
import type { Line } from './pgn'

export interface Spot {
  at: BookNode
  line: Line // the line being followed; changes when a move turns into another one
}

export const lineOver = ({ at, line }: Spot): boolean => at.ends.includes(line)

// The move the line plays next, whoever's turn it is.
export const bookMove = ({ at, line }: Spot): Move | null =>
  at.kids.find((k) => k.lines.includes(line))?.move ?? null

// Where a move leads in the book, or null when the book doesn't have it. Another
// move order into a book position still counts as the book.
export function follow(
  { at, line }: Spot,
  san: string,
  transpose: (from: BookNode, san: string) => BookNode | undefined,
  rand: () => number = Math.random,
): Spot | null {
  const next = at.kids.find((k) => k.move!.san === san) ?? transpose(at, san)
  if (!next) return null
  return { at: next, line: next.lines.includes(line) ? line : next.lines[Math.floor(rand() * next.lines.length)] }
}

const SURPRISE_FROM = 3 // enough that the pick can't be guessed

export function surprise(lines: Line[], stats: Record<string, Stat>, rand: () => number = Math.random): Line {
  const weakest = byWeakness(lines, (l) => l.name, stats).slice(0, SURPRISE_FROM)
  return weakest[Math.floor(rand() * weakest.length)]
}
