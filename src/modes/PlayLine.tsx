import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Move } from 'chess.js'
import type { Api } from 'chessground/api'
import { Board, syncBoard } from '../components/Board'
import { Choices } from '../components/Choices'
import { ModeHead } from '../components/ModeHead'
import { MoveInput } from '../components/MoveInput'
import { MoveList } from '../components/MoveList'
import { saveSparGame, sparGame } from '../lib/analyze'
import { buildBook, label, lineState, transposer, type BookNode } from '../lib/book'
import { startEngine, type Engine } from '../lib/engine'
import { beep, shake, useLater } from '../lib/fx'
import { bump, saveHistory, type History } from '../lib/history'
import type { LearnData } from '../lib/learn'
import type { Line } from '../lib/pgn'
import { bookMove, follow, lineOver, surprise, type Spot } from '../lib/playline'
import { RUNGS } from '../lib/spar'

const SURPRISE = -1
const REPLY_MS = 450 // long enough to see your own move land first
const STRENGTH_KEY = 'cm.lineStrength'
const other = (c: 'White' | 'Black') => (c === 'White' ? 'Black' : 'White')
const sentence = (s: string) => s[0].toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.')

type Phase = 'setup' | 'book' | 'left' | 'free' | 'over'
type End = { good: boolean | null; text: string }

function savedStrength(): number {
  const n = Number(localStorage.getItem(STRENGTH_KEY) ?? 1)
  return RUNGS[n] ? n : 1
}

// Play an opening line as a game. The computer answers from the book for as long
// as the book lasts, then plays on by itself at the strength chosen.
export function PlayLine({ lines, history, learn, user, first, onOpen, onExit }: {
  lines: Line[]
  history: History
  learn: LearnData
  user: string
  first?: Line // picked before arriving here
  onOpen: (hash: string) => void
  onExit: () => void
}) {
  const systems = useMemo(() => [...new Set(lines.map((l) => l.system))], [lines])
  const [system, setSystem] = useState(first?.system ?? systems[0])
  const [pick, setPick] = useState(first?.idx ?? SURPRISE)
  const [side, setSide] = useState<'mine' | 'facing'>('mine')
  const [strength, setStrength] = useState(savedStrength)
  const [phase, setPhase] = useState<Phase>('setup')
  const [note, setNote] = useState('')
  const [end, setEnd] = useState<End | null>(null)
  const [thinking, setThinking] = useState(false)
  const [err, setErr] = useState('')
  const [, force] = useState(0)

  const mineLines = lines.filter((l) => l.system === system)
  const trained = mineLines[0].trainAs
  const colour = side === 'mine' ? trained : other(trained)
  const my = colour === 'White' ? 'w' : 'b'

  const cg = useRef<Api | null>(null)
  const eng = useRef<Engine | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const later = useLater()
  const g = useRef({
    id: 0, // a new game drops replies still on their way
    chess: new Chess(),
    spot: null as Spot | null, // null once the book is behind us
    transpose: (() => undefined) as (from: BookNode, san: string) => BookNode | undefined,
    lm: null as [string, string] | null,
    tried: null as Move | null, // the move that left the book, while we ask about it
    bookPlies: 0,
    missed: false,
    scored: false, // the line has gone into the drill record
  })

  const paint = (mine: boolean) => {
    const s = g.current
    syncBoard(cg.current!, s.chess, my, mine, s.lm)
    force((n) => n + 1)
  }

  // Before a game the board shows where the chosen line ends up.
  const chosen = pick === SURPRISE ? null : lines[pick]
  useEffect(() => {
    if (phase !== 'setup') return
    const last = chosen?.moves[chosen.moves.length - 1]
    cg.current!.setAutoShapes([])
    cg.current!.set({ orientation: my === 'w' ? 'white' : 'black' })
    syncBoard(cg.current!, new Chess(last?.after), my, false, last ? [last.from, last.to] : null)
  }, [phase, chosen, my])

  useEffect(() => () => {
    g.current.id++
    eng.current?.quit()
    eng.current = null
  }, [])

  function start() {
    const s = g.current
    const root = buildBook(mineLines)
    s.id++
    s.chess = new Chess()
    s.spot = { at: root, line: chosen ?? surprise(mineLines, history.lines) }
    s.transpose = transposer(root)
    s.lm = null
    s.tried = null
    s.bookPlies = 0
    s.missed = false
    s.scored = false
    localStorage.setItem(STRENGTH_KEY, String(strength))
    cg.current!.setAutoShapes([])
    setNote('')
    setEnd(null)
    setErr('')
    setThinking(false)
    setPhase('book')
    wrap.current?.scrollIntoView({ block: 'nearest' }) // on a phone the Play button is far below the board
    if (s.chess.turn() === my) paint(true)
    else reply()
  }

  function play(m: { from: string; to: string; promotion?: string }): Move {
    const s = g.current
    const mv = s.chess.move(m)
    s.lm = [mv.from, mv.to]
    return mv
  }

  // One result per line, the same record the drill keeps. Only your own side is
  // the repertoire, so facing it says nothing about what you remember.
  function score(missed: boolean) {
    const s = g.current
    if (side !== 'mine' || s.scored || !s.spot) return
    s.scored = true
    bump(history.lines, s.spot.line.name, missed)
    saveHistory(history)
  }

  // after a move the book has
  function inBook(mv: Move, spot: Spot) {
    const s = g.current
    s.spot = spot
    s.bookPlies = s.chess.history().length
    const why = spot.line.comments[mv.after]
    if (why) setNote(`${label(s.bookPlies, mv.san)}: ${sentence(why)}`)
    if (!lineOver(spot)) return
    score(s.missed)
    setPhase('free')
  }

  function settle(resigned = false): boolean {
    const s = g.current
    const c = s.chess
    if (!resigned && !c.isGameOver()) return false
    const won = !resigned && c.isCheckmate() && c.turn() !== my
    const text = resigned
      ? 'You resigned.'
      : c.isCheckmate()
        ? won ? 'Checkmate. You won.' : 'Checkmate. The computer won.'
        : c.isStalemate() ? 'Draw by stalemate.' : 'The game is a draw.'
    s.id++
    setThinking(false)
    setEnd({ good: won ? true : resigned || c.isCheckmate() ? false : null, text })
    setPhase('over')
    history.sessions.push({ mode: 'playline', at: new Date().toISOString(), moves: Math.ceil(c.history().length / 2), good: won ? 1 : 0 })
    saveHistory(history)
    if (c.history().length > 1)
      void saveSparGame(sparGame(c, my, RUNGS[strength].name, resigned, Math.round(Date.now() / 1000), user))
    paint(false)
    return true
  }

  function reply() {
    const s = g.current
    const id = s.id
    paint(false)
    const m = s.spot && !lineOver(s.spot) ? bookMove(s.spot) : null
    if (m) {
      later(REPLY_MS, () => {
        if (id !== s.id) return
        const next = follow(s.spot!, m.san, s.transpose)!
        inBook(play(m), next)
        beep(false)
        if (!settle()) paint(true)
      })
      return
    }
    setThinking(true)
    ;(async () => {
      const uci = await (eng.current ??= startEngine()).playFen(s.chess.fen(), RUNGS[strength])
      if (id !== s.id) return
      setThinking(false)
      if (!uci) throw new Error('no move')
      play({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      beep(false)
      if (!settle()) paint(true)
    })().catch(() => {
      if (id !== s.id) return
      setThinking(false)
      setErr('The computer stopped answering. Start the game again to reload it.')
    })
  }

  function onMove(from: string, to: string) {
    const s = g.current
    if ((phase !== 'book' && phase !== 'free') || s.chess.turn() !== my) return
    cg.current!.setAutoShapes([])
    if (phase === 'free') setNote('')
    const before = s.spot
    let mv: Move
    try {
      mv = play({ from, to, promotion: 'q' })
    } catch {
      return paint(true)
    }
    if (before && !lineOver(before)) {
      const next = follow(before, mv.san, s.transpose)
      if (next) {
        setNote('')
        inBook(mv, next)
      } else if (side === 'mine') {
        // your own repertoire: stop and ask, before the mistake becomes the game
        s.tried = mv
        s.missed = true
        beep(false)
        shake(wrap.current)
        setPhase('left')
        return paint(false)
      } else {
        const m = bookMove(before)!
        s.spot = null
        setNote(`${label(s.chess.history().length, mv.san)} isn’t in the book, which goes ${label(s.chess.history().length, m.san)}. The computer is thinking for itself now.`)
        setPhase('free')
      }
    }
    beep(true)
    if (!settle()) reply()
  }

  function takeBack() {
    const s = g.current
    s.chess.undo()
    s.tried = null
    const last = s.chess.history({ verbose: true }).at(-1)
    s.lm = last ? [last.from, last.to] : null
    setPhase('book')
    paint(true)
  }

  function playOn() {
    const s = g.current
    score(true)
    s.tried = null
    s.spot = null
    setNote('You are out of your book. The computer is thinking for itself now.')
    setPhase('free')
    if (!settle()) reply()
  }

  function showMove() {
    const s = g.current
    const m = s.spot && bookMove(s.spot)
    if (!m) return
    s.missed = true
    cg.current!.setAutoShapes([{ orig: m.from, dest: m.to, brush: 'green' }])
  }

  const s = g.current
  const sans = s.chess.history()
  const myTurn = s.chess.turn() === my && (phase === 'book' || phase === 'free') && !thinking && !err
  const spot = s.spot
  const plan = learn.systems[system]
  const known = spot && (pick !== SURPRISE || phase === 'free' || phase === 'over')
  const expected = phase === 'left' && spot ? bookMove(spot) : null
  const expectedWhy = expected && spot!.line.comments[expected.after]

  const board = (
    <div>
      <div ref={wrap} className="boardbox">
        <Board onReady={(api) => (cg.current = api)} onMove={onMove} />
      </div>
      <p className="boardfoot">
        {phase === 'setup'
          ? chosen ? `Where the line ends: ${chosen.name}` : 'The computer picks one of the lines you know least'
          : `You are ${colour}. ${known ? spot.line.name : system}, computer at ${RUNGS[strength].name.toLowerCase()} strength.`}
      </p>
    </div>
  )

  return (
    <>
      <ModeHead title="Play a line" sub="The computer plays the other side of your opening, then the game goes on" onExit={onExit} />
      <div className="play">
        {board}
        {phase === 'setup' ? (
          <div className="side">
            <Choices
              inline
              legend="Opening"
              options={systems.map((x) => ({ value: x, label: x }))}
              value={system}
              onPick={(x) => (setSystem(x), setPick(SURPRISE))}
            />
            <Choices
              inline
              legend="Your side"
              options={[
                { value: 'mine', label: `${trained}, your repertoire` },
                { value: 'facing', label: `${other(trained)}, against it` },
              ]}
              value={side}
              onPick={setSide}
            />
            <Choices
              legend="Line"
              options={[
                { value: SURPRISE, label: 'Surprise me', end: 'Stays hidden' },
                ...mineLines.map((l) => {
                  const st = lineState(history.lines[l.name])
                  return { value: l.idx, label: l.name.replace(`${system}, `, ''), end: <span className={st.weak ? 'bad' : ''}>{st.text}</span> }
                }),
              ]}
              value={pick}
              onPick={setPick}
            />
            <label className="field">
              Computer strength after the line
              <select value={strength} onChange={(e) => setStrength(+e.target.value)}>
                {RUNGS.map((r, i) => <option key={r.name} value={i}>{r.name}: {r.blurb}</option>)}
              </select>
            </label>
            <button className="primary big" onClick={start}>{pick === SURPRISE ? 'Play' : 'Play this line'}</button>
          </div>
        ) : (
          <div className="side">
            <div className={'feedback ' + (phase === 'left' || err || end?.good === false ? 'bad' : end?.good ? 'good' : '')} role="status">
              <div className="prompt">
                {err || end?.text
                  || (phase === 'left' ? `${label(sans.length, s.tried!.san)} leaves your book.`
                    : thinking ? 'The computer is thinking…'
                      : myTurn ? 'Your move.' : 'The computer is moving…')}
              </div>
              {phase === 'left'
                ? <p>Your line has something else here. Take the move back and find it, or play on with yours.</p>
                : note && <p>{note}</p>}
              {phase === 'free' && spot && sans.length <= s.bookPlies + 1 && <p>That is the end of {spot.line.name}. The rest is up to you.</p>}
            </div>
            {phase === 'left' && (
              <>
                <div className="acts inline">
                  <button className="primary" autoFocus onClick={takeBack}>Take it back</button>
                  <button onClick={playOn}>Play on</button>
                </div>
                <details className="reveal">
                  <summary>Show the book move</summary>
                  <p>{label(sans.length, expected!.san)} {expectedWhy && sentence(expectedWhy)}</p>
                </details>
              </>
            )}
            {(phase === 'book' || phase === 'free') && <MoveInput fen={() => s.chess.fen()} disabled={!myTurn} onMove={onMove} />}
            {phase === 'free' && spot && side === 'mine' && plan && (
              <div className="panel">
                <h2>The plan from here</h2>
                <p>{plan.plans}</p>
              </div>
            )}
            <MoveList sans={sans} bookPlies={s.bookPlies} />
            {phase === 'over' && (
              <p className="dim">
                {s.bookPlies >= sans.length ? 'The whole game was book.' : `You were in the book for ${s.bookPlies} of ${sans.length} moves by both sides.`}
                {sans.length > 1 && ' The game is saved with your others, ready to analyse.'}
              </p>
            )}
            <div className="acts inline">
              {phase === 'over' ? (
                <>
                  <button className="primary" autoFocus onClick={start}>Play again</button>
                  <button onClick={() => setPhase('setup')}>Choose another line</button>
                  {sans.length > 1 && <button onClick={() => onOpen('analysis')}>Analyse your games</button>}
                </>
              ) : (
                <>
                  {phase === 'book' && <button disabled={!myTurn} onClick={showMove}>Show the book move</button>}
                  {phase !== 'left' && sans.length > 1 && !err && <button onClick={() => settle(true)}>Resign</button>}
                  <button onClick={() => (s.id++, setThinking(false), setErr(''), setPhase('setup'))}>Change line</button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  )
}
