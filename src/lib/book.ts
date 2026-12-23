// The opening book: one system's lines folded into a tree, so shared moves are
// read once and each branch is a decision. His synced games are walked down the
// same tree to show where they leave it. No engine, no guesses: only counts.
import { Chess, type Move } from 'chess.js'
import type { Stat } from './history'
import { moveKey } from './learn'
import { epd } from './openings'
import type { Line } from './pgn'
import { WEAK_RATE, WEAK_STAT_MIN } from './recommend'

export interface BookNode {
  key: string // the moves so far, space separated; '' at the start
  ply: number // moves played to reach it
  move: Move | null // the move that led here
  kids: BookNode[]
  lines: Line[] // every line through here
  ends: Line[] // lines that stop here
  games: number // synced games that got this far
  left: Record<string, number> // moves played from here that the book doesn't have
}

const node = (key: string, ply: number, move: Move | null): BookNode => ({
  key, ply, move, kids: [], lines: [], ends: [], games: 0, left: {},
})

export function buildBook(lines: Line[]): BookNode {
  const root = node('', 0, null)
  for (const l of lines) {
    let at = root
    at.lines.push(l)
    for (const m of l.moves) {
      let next = at.kids.find((k) => k.move!.san === m.san)
      if (!next) at.kids.push((next = node(`${at.key} ${m.san}`.trim(), at.ply + 1, m)))
      next.lines.push(l)
      at = next
    }
    at.ends.push(l)
  }
  return root
}

export function allNodes(n: BookNode): BookNode[] {
  return [n, ...n.kids.flatMap(allNodes)]
}

// The first moves of a PGN without replaying it: hundreds of games are read each
// time a page opens, and only the opening matters here.
export function openingSans(pgn: string, max: number): string[] {
  return pgn
    .replace(/^\s*\[.*\]\s*$/gm, '')
    .replace(/\{[^}]*\}/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^\d+\.+/, ''))
    .filter((t) => /^([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?|O-O(-O)?)[+#]?$/.test(t))
    .slice(0, max)
}

// The book position a move outside the tree reaches anyway, by another move order.
export function transposer(root: BookNode): (from: BookNode, san: string) => BookNode | undefined {
  const byPosition = new Map(allNodes(root).filter((n) => n.move).map((n) => [epd(n.move!.after), n]))
  const known = new Map<string, BookNode | undefined>()
  return (from, san) => {
    const key = `${from.key} ${san}`
    if (!known.has(key)) {
      let to: BookNode | undefined
      try {
        to = byPosition.get(epd(new Chess(from.move?.after).move(san).after))
      } catch {
        // not a move here: treat it as leaving the book
      }
      known.set(key, to)
    }
    return known.get(key)
  }
}

// A game that never starts the system (another first move) says nothing about it.
export function walkGame(root: BookNode, sans: string[], transpose = transposer(root)): void {
  let at = root
  for (const san of sans) {
    const next = at.kids.find((k) => k.move!.san === san) ?? (at.kids.length && at !== root ? transpose(at, san) : undefined)
    if (!next) {
      if (at !== root && at.kids.length) at.left[san] = (at.left[san] ?? 0) + 1
      return
    }
    next.games++
    at = next
  }
}

export interface Exit {
  node: BookNode // the position the game left from
  mine: boolean // he left it, rather than the opponent
  san: string // what was played instead
  games: number
}

export const EXIT_MIN = 2 // once is an accident

export function exits(root: BookNode, color: 'w' | 'b'): Exit[] {
  return allNodes(root)
    .flatMap((n) =>
      Object.entries(n.left).map(([san, games]) => ({
        node: n, san, games, mine: (n.ply % 2 === 0 ? 'w' : 'b') === color,
      })),
    )
    .filter((e) => e.games >= EXIT_MIN)
    .sort((a, b) => b.games - a.games)
}

export const label = (ply: number, san: string): string => moveKey(ply - 1, san).replace(/^(\d+\.)(?!\.)/, '$1 ')

export function lineState(s: Stat | undefined): { weak: boolean; text: string } {
  if (!s?.seen) return { weak: false, text: 'Not drilled yet' }
  const weak = s.missed >= WEAK_STAT_MIN && s.missed / s.seen >= WEAK_RATE
  return weak
    ? { weak, text: `Needs work: missed ${s.missed} of ${s.seen}` }
    : { weak, text: `${s.seen - s.missed} of ${s.seen} right` }
}

// Traps that start the way this system does. The other side's traps count only
// when they run deeper into it, since those are the ones to watch for.
export function trapsFor(root: BookNode, traps: Line[]): Line[] {
  const as = root.lines[0]?.trainAs
  return traps.filter((t) => {
    let at: BookNode | undefined = root
    let n = 0
    while (n < t.moves.length && (at = at.kids.find((k) => k.move!.san === t.moves[n].san))) n++
    return n >= (t.trainAs === as ? 2 : 3)
  })
}
