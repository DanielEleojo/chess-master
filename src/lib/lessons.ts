// Lessons: short steps on a real board, one question at a time. Static and
// hand-written (public/data/lessons.json), checked by scripts/validate-lessons.mjs.
import { Chess } from 'chess.js'
import type { Line } from './pgn'

interface Base {
  fen: string
  as: 'White' | 'Black'
  prompt: string
}
export interface Watch extends Base {
  kind: 'watch'
  moves: string[] // san, played out on the board
  why: string
}
export interface Find extends Base {
  kind: 'find'
  moves: string[] // san, starting with his move; the reply is played for him
  hint: string
  why: string
}
export interface Choose extends Base {
  kind: 'choose'
  options: { text: string; ok?: boolean; why: string }[]
}
export type Step = Watch | Find | Choose

export interface PlayOutSetup {
  name: string
  fen: string
  as: 'White' | 'Black'
  goal: 'win' | 'draw'
  tip: string
}
export interface LessonFile {
  lessons: Record<string, Step[]>
  playouts: Record<string, PlayOutSetup[]>
}
export const emptyLessons = (): LessonFile => ({ lessons: {}, playouts: {} })

// A step as a fen-rooted Line, so the shared drill engine walks it.
export function stepLine(s: Watch | Find): Line {
  const c = new Chess(s.fen)
  for (const m of s.moves) c.move(m)
  return {
    idx: 0,
    name: s.prompt,
    system: 'Lesson',
    trainAs: s.as,
    moves: c.history({ verbose: true }),
    comments: {},
    fen: s.fen,
  }
}
