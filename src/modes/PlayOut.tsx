import { useEffect, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { Api } from 'chessground/api'
import { Board, syncBoard } from '../components/Board'
import { ModeHead } from '../components/ModeHead'
import { MoveInput } from '../components/MoveInput'
import { startEngine, type Engine } from '../lib/engine'
import { beep } from '../lib/fx'
import { saveHistory, type History } from '../lib/history'
import type { PlayOutSetup } from '../lib/lessons'
import { recordSkill } from '../lib/mastery'
import type { Skill } from '../lib/skills'

const REPLY_MS = 200

// Technique is only learnt by doing it against someone who resists: play the
// ending to its result against Stockfish at full strength.
export function PlayOut({ skill, setup, history, onExit }: {
  skill: Skill
  setup: PlayOutSetup
  history: History
  onExit: () => void
}) {
  const my = setup.as === 'White' ? 'w' : 'b'
  const chess = useRef(new Chess(setup.fen))
  const cg = useRef<Api | null>(null)
  const eng = useRef<Engine | null>(null)
  const lm = useRef<[string, string] | null>(null)
  const game = useRef(0) // a restart drops the reply still being thought about
  const [end, setEnd] = useState<{ good: boolean; text: string } | null>(null)
  const [moves, setMoves] = useState(0)
  const [turn, setTurn] = useState(false)
  const [err, setErr] = useState('')

  const paint = (mine: boolean) => {
    syncBoard(cg.current!, chess.current, my, mine, lm.current)
    setTurn(mine)
  }

  function settle(): boolean {
    const c = chess.current
    if (!c.isGameOver()) return false
    const won = c.isCheckmate() && c.turn() !== my
    const good = setup.goal === 'win' ? won : won || c.isDraw()
    const how = c.isCheckmate()
      ? won ? 'Checkmate.' : 'You were mated.'
      : c.isStalemate()
        ? 'Stalemate: the king had no move and wasn’t in check.'
        : c.isInsufficientMaterial()
          ? 'Draw: there isn’t enough left to mate with.'
          : 'Draw by repetition or the fifty-move rule.'
    recordSkill(history, skill.id, good)
    history.sessions.push({ mode: 'playout', at: new Date().toISOString(), cards: 1, good: good ? 1 : 0 })
    saveHistory(history)
    beep(good)
    paint(false)
    setEnd({ good, text: how })
    return true
  }

  async function reply() {
    const g = game.current
    paint(false)
    try {
      const { best } = await (eng.current ??= startEngine()).evalFen(chess.current.fen(), REPLY_MS)
      if (g !== game.current || !best) return
      chess.current.move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] })
      lm.current = [best.slice(0, 2), best.slice(2, 4)]
      if (!settle()) paint(true)
    } catch {
      setErr('The engine stopped. Start again to reload it.')
    }
  }

  function onMove(from: string, to: string) {
    const c = chess.current
    if (c.turn() !== my || end) return
    try {
      c.move({ from, to, promotion: 'q' })
    } catch {
      return paint(true)
    }
    lm.current = [from, to]
    setMoves((n) => n + 1)
    if (!settle()) void reply()
  }

  function start() {
    game.current++
    chess.current = new Chess(setup.fen)
    lm.current = null
    setEnd(null)
    setErr('')
    setMoves(0)
    cg.current!.set({ orientation: my === 'w' ? 'white' : 'black' })
    if (chess.current.turn() === my) paint(true)
    else void reply()
  }

  useEffect(() => {
    ;(window as any).cmFen = () => chess.current.fen() // dev hook, pairs with cmMove
    start()
    return () => {
      game.current++
      eng.current?.quit()
      eng.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <ModeHead title={setup.name} sub={`${skill.name}: ${setup.goal} this against full-strength Stockfish`} onExit={onExit} />
      <div className="play">
        <div><Board onReady={(api) => (cg.current = api)} onMove={onMove} /></div>
        <div className="side lesson">
          <p className="lede">{setup.tip}</p>
          <div className={'feedback' + (end ? (end.good ? ' good' : ' bad') : '')} role="status">
            {err || (end
              ? `${end.text} ${end.good ? `Done in ${moves} moves.` : `The goal was to ${setup.goal}. Try it again.`}`
              : turn ? 'Your move.' : 'Stockfish is thinking…')}
          </div>
          {!end && <MoveInput fen={() => chess.current.fen()} disabled={!turn} onMove={onMove} />}
          <div className="acts inline">
            {end?.good && <button className="primary" autoFocus onClick={onExit}>Back to {skill.name.toLowerCase()}</button>}
            <button className={end && !end.good ? 'primary' : ''} onClick={start}>Start again</button>
          </div>
        </div>
      </div>
    </>
  )
}
