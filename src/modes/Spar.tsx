import { useEffect, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { Api } from 'chessground/api'
import { Board, syncBoard } from '../components/Board'
import { Choices } from '../components/Choices'
import { ModeHead } from '../components/ModeHead'
import { MoveInput } from '../components/MoveInput'
import { MoveList } from '../components/MoveList'
import { startEngine, type Engine } from '../lib/engine'
import { RUNGS, WINS_TO_CLIMB } from '../lib/spar'
import { saveSparGame, sparGame } from '../lib/analyze'
import { beep } from '../lib/fx'
import { sanUpto } from '../lib/drill'
import type { Line } from '../lib/pgn'

// Sparring — ticket 014's rough take, built to be reacted to, not to be right.
//
// Round 2: starving the search (nodes 1) did NOT make it weak — Stockfish's move
// ordering defends scholar's mate on one node. Daniel still lost to the floor, so
// 002's MultiPV softmax is now the dial: search wide enough to *have* candidates,
// then pick sloppily among them. `temp` (centipawns) is the sloppiness.
const mmss = (ms: number) =>
  Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0')

export function Spar({ lines, user, onExit }: { lines: Line[]; user: string; onExit: () => void }) {
  // ponytail: localStorage, not data/*.json — the ladder rung is one number of UI
  // state, and the training record it might feed is still fog on the map.
  // starts at the floor: everything below the current rung renders "beaten", so any
  // higher default would claim wins he never had. Jumping ahead is one click.
  const [rung, setRung] = useState(() => +(localStorage.getItem('cm.rung') ?? 0) || 0)
  const [wins, setWins] = useState(() => +(localStorage.getItem('cm.wins') ?? 0) || 0)
  const [pick, setPick] = useState<'w' | 'b' | 'r'>('w')
  const [lineIdx, setLineIdx] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const [, force] = useState(0)

  const cg = useRef<Api | null>(null)
  const engRef = useRef<Engine | null>(null)
  const rungRef = useRef(rung)
  rungRef.current = rung
  const winsRef = useRef(wins)
  winsRef.current = wins
  // manual jumps start the new rung's count from scratch — earned wins are per rung
  const jumpTo = (i: number) => (setRung(i), setWins(0))
  const st = useRef({
    chess: new Chess(),
    my: 'w' as 'w' | 'b',
    lm: null as [string, string] | null,
    over: '',
    thinking: false,
    id: 0, // bumped per game — a late bestmove from the previous game is dropped
    clock: { w: 0, b: 0 },
    since: 0,
    book: '',
  })

  const repaint = () => {
    const s = st.current
    syncBoard(cg.current!, s.chess, s.my, !s.over && !s.thinking && s.chess.turn() === s.my, s.lm)
    force((n) => n + 1)
  }

  // charge the side that just moved
  function bill() {
    const s = st.current
    const now = Date.now()
    s.clock[s.chess.turn() === 'w' ? 'b' : 'w'] += now - s.since
    s.since = now
  }

  function finished() {
    const s = st.current
    const c = s.chess
    if (!c.isGameOver()) return false
    const won = c.isCheckmate() && c.turn() !== s.my
    s.over = c.isCheckmate()
      ? won
        ? 'Checkmate. You won.'
        : 'Checkmate. The computer won.'
      : c.isStalemate()
        ? 'Draw by stalemate.'
        : 'Draw.'
    if (won) promote()
    record(false)
    return true
  }

  // The game goes where his real games go — analysis mode lists it, the same
  // engine walk flags it, and the coach reads it from there. No new rung.
  function record(resigned: boolean) {
    const s = st.current
    if (s.chess.history().length < 2) return // nothing worth walking
    void saveSparGame(
      sparGame(
        s.chess,
        s.my,
        RUNGS[rungRef.current].name,
        resigned,
        Math.round(Date.now() / 1000),
        user,
      ),
    )
  }

  // Round 3: a beaten rung is retired for good — the ladder only ever goes up, so
  // the opponent stays just above him instead of becoming something to farm.
  // Round 4: it takes WINS_TO_CLIMB wins, so one lucky game doesn't move it.
  function promote() {
    const s = st.current
    const cur = RUNGS[rungRef.current]
    const w = winsRef.current + 1
    if (w < WINS_TO_CLIMB) {
      setWins(w)
      s.over += ` That is ${w} of ${WINS_TO_CLIMB} against ${cur.name}. One more moves you up.`
      return
    }
    const next = Math.min(RUNGS.length - 1, rungRef.current + 1)
    if (next === rungRef.current) {
      s.over += ' There is no level above this one.'
      return
    }
    s.over += ` You have moved up to ${RUNGS[next].name}.`
    jumpTo(next)
  }

  async function engineMove(id: number) {
    const s = st.current
    s.thinking = true
    repaint()
    const eng = (engRef.current ??= startEngine())
    const r = RUNGS[rungRef.current]
    const uci = await eng.playFen(s.chess.fen(), r)
    if (id !== s.id) return
    s.thinking = false
    if (uci) {
      // ponytail: auto-queen, same as the drill — underpromotion never comes up here
      const mv = s.chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci[4] ?? 'q',
      })
      bill()
      s.lm = [mv.from, mv.to]
      beep(false)
    }
    finished()
    repaint()
  }

  function onMove(from: string, to: string) {
    const s = st.current
    if (s.over || s.thinking || s.chess.turn() !== s.my) return
    let mv
    try {
      mv = s.chess.move({ from, to, promotion: 'q' })
    } catch {
      return repaint()
    }
    bill()
    s.lm = [mv.from, mv.to]
    beep(true)
    if (finished()) return repaint()
    void engineMove(s.id)
  }

  // start the game once the board exists (child effects run before this one)
  useEffect(() => {
    if (!playing) return
    const s = st.current
    const line = lineIdx >= 0 ? lines[lineIdx] : null
    s.id++
    s.my = line
      ? line.trainAs === 'White'
        ? 'w'
        : 'b'
      : pick === 'r'
        ? Math.random() < 0.5
          ? 'w'
          : 'b'
        : pick
    s.chess = new Chess()
    for (const m of line?.moves ?? []) s.chess.move(m.san)
    const last = line?.moves[line.moves.length - 1]
    s.lm = last ? [last.from, last.to] : null
    s.book = line ? `${line.name}: ${sanUpto(line, line.moves.length)}` : ''
    s.over = ''
    s.thinking = false
    s.clock = { w: 0, b: 0 }
    s.since = Date.now()
    cg.current!.set({ orientation: s.my === 'w' ? 'white' : 'black' })
    // dev hooks — cmPromote drives the ratchet without having to beat the engine
    ;(window as any).cmSpar = () => ({ fen: s.chess.fen(), over: s.over, thinking: s.thinking })
    ;(window as any).cmPromote = () => (promote(), repaint())
    repaint()
    if (s.chess.turn() !== s.my) void engineMove(s.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing])

  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => force((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [playing])

  useEffect(() => {
    localStorage.setItem('cm.rung', String(rung))
    localStorage.setItem('cm.wins', String(wins))
  }, [rung, wins])

  useEffect(() => () => engRef.current?.quit(), [])

  const level = (
    <p className="level">
      <b>{RUNGS[rung].name}</b>
      <small>{wins} of {WINS_TO_CLIMB} wins to move up</small>
    </p>
  )
  if (!playing)
    return (
      <>
        <ModeHead title="Sparring" sub="Beat a level twice to move up. Levels only go up." onExit={onExit} right={level} />
        <div className="setup">
          <Choices
            legend="Strength"
            options={RUNGS.map((r, i) => ({
              value: i,
              label: r.name,
              note: r.blurb[0].toUpperCase() + r.blurb.slice(1),
              end: i < rung ? 'Beaten' : i === rung && wins ? `${wins} of ${WINS_TO_CLIMB} wins` : '',
              disabled: i < rung,
            }))}
            value={rung}
            onPick={jumpTo}
          />
          <p className="sub">You can jump ahead, but not back down, and a jump starts the win count again.</p>
          <label className="field">
            Start from
            <select value={lineIdx} onChange={(e) => setLineIdx(+e.target.value)}>
              <option value={-1}>The first move</option>
              {lines.map((l) => (
                <option key={l.idx} value={l.idx}>The end of {l.name} (you are {l.trainAs})</option>
              ))}
            </select>
          </label>
          {lineIdx < 0 && (
            <Choices
              inline
              legend="Your colour"
              options={[{ value: 'w', label: 'White' }, { value: 'b', label: 'Black' }, { value: 'r', label: 'Random' }]}
              value={pick}
              onPick={setPick}
            />
          )}
          <button className="primary big" onClick={() => (setPlaying(true), scrollTo(0, 0))}>Play {RUNGS[rung].name}</button>
        </div>
      </>
    )

  const s = st.current
  const live = !s.over
  const running = live ? Date.now() - s.since : 0
  const el = { w: s.clock.w, b: s.clock.b }
  if (live) el[s.chess.turn()] += running
  const hist = s.chess.history()
  const won = s.over.includes('You won')
  return (
    <>
      <ModeHead title="Sparring" sub={s.book ? `From ${s.book}` : 'From the first move'} onExit={onExit} right={level} />
      <div className="play">
        <div>
          <Board onReady={(api) => (cg.current = api)} onMove={onMove} />
          <p className="boardfoot">You are {s.my === 'w' ? 'White' : 'Black'}.</p>
        </div>
        <div className="side">
          <div className={'feedback ' + (s.over ? (won ? 'good' : 'bad') : '')} role="status">
            <div className="prompt">{s.over || (s.thinking ? 'The computer is thinking…' : 'Your move.')}</div>
            {s.over && hist.length >= 2 && <p>The game is saved with your others, ready to analyse.</p>}
          </div>
          {live && <MoveInput fen={() => s.chess.fen()} disabled={s.thinking} onMove={onMove} />}
          <dl className="tally">
            <div><dt>Your time</dt><dd>{mmss(el[s.my])}</dd></div>
            <div><dt>Computer</dt><dd>{mmss(el[s.my === 'w' ? 'b' : 'w'])}</dd></div>
          </dl>
          <MoveList sans={hist} />
          <label className="field">
            Strength
            <select value={rung} onChange={(e) => jumpTo(+e.target.value)}>
              {RUNGS.map((r, i) => <option key={r.name} value={i} disabled={i < rung}>{r.name}: {r.blurb}</option>)}
            </select>
          </label>
          <div className="acts inline">
            <button className={live ? '' : 'primary'} onClick={() => setPlaying(false)}>New game</button>
            {live && <button onClick={() => ((s.over = 'You resigned.'), record(true), repaint())}>Resign</button>}
          </div>
        </div>
      </div>
    </>
  )
}
