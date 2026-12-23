import { useEffect, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { Api } from 'chessground/api'
import { Board, syncBoard } from '../components/Board'
import { ModeHead } from '../components/ModeHead'
import { MoveInput } from '../components/MoveInput'
import { makeDrill, type Drill } from '../lib/drill'
import { beep, shake, useLater } from '../lib/fx'
import { saveHistory, type History } from '../lib/history'
import { stepLine, type Step } from '../lib/lessons'
import { finishLesson } from '../lib/mastery'
import type { Skill } from '../lib/skills'

type Result = 'good' | 'bad' | null

// One question at a time. A miss gives a hint, a second miss shows the move,
// and either way he plays it himself before the next step.
export function Lesson({ skill, steps, history, onExit }: {
  skill: Skill
  steps: Step[]
  history: History
  onExit: () => void
}) {
  const [i, setI] = useState(0)
  const [done, setDone] = useState(false) // this step answered
  const [over, setOver] = useState(false)
  const [say, setSay] = useState<{ text: string; cls: string }>({ text: '', cls: '' })
  const [tried, setTried] = useState<number[]>([]) // wrong options already picked
  const [results, setResults] = useState<Result[]>(() => steps.map(() => null))
  const [turn, setTurn] = useState(false)
  const cg = useRef<Api | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const drill = useRef<Drill | null>(null)
  const misses = useRef(0)
  const run = useRef(0) // a replay or a new step cancels the moves still queued
  const later = useLater()
  const s = steps[i]

  const mark = (r: Result) => setResults((rs) => rs.map((x, k) => (k === i ? (x ?? r) : x)))

  function begin(k: number) {
    const st = steps[k]
    const mine = ++run.current
    const uc = st.as === 'White' ? 'w' : 'b'
    misses.current = 0
    drill.current = null
    setI(k)
    setDone(false)
    setTried([])
    setSay({ text: '', cls: '' })
    setTurn(st.kind === 'find')
    cg.current!.setAutoShapes([])
    cg.current!.set({ orientation: st.as === 'White' ? 'white' : 'black' })
    const c = new Chess(st.fen)
    if (st.kind === 'find') {
      drill.current = makeDrill(stepLine(st))
      syncBoard(cg.current!, drill.current.chess, uc, true, null)
      return
    }
    syncBoard(cg.current!, c, uc, false, null)
    if (st.kind === 'choose') return
    const step = (n: number) => {
      if (mine !== run.current) return
      if (n >= st.moves.length) {
        setSay({ text: st.why, cls: '' })
        setDone(true)
        setResults((rs) => rs.map((x, j) => (j === k ? 'good' : x)))
        return
      }
      const m = c.move(st.moves[n])
      syncBoard(cg.current!, c, uc, false, [m.from, m.to])
      later(900, () => step(n + 1))
    }
    later(700, () => step(0))
  }

  function onMove(from: string, to: string) {
    const d = drill.current
    if (!d || d.done() || s.kind !== 'find') return
    const r = d.tryMove(from, to)
    if (!r.ok) {
      misses.current++
      mark('bad')
      beep(false)
      shake(wrap.current)
      syncBoard(cg.current!, d.chess, d.uc, true, null)
      const got = r.got?.san ?? 'That move'
      if (misses.current === 1) setSay({ text: `${got} isn’t it. ${s.hint}`, cls: 'bad' })
      else {
        setSay({ text: `The move is ${r.exp.san}. Play it to see why.`, cls: 'bad' })
        cg.current!.setAutoShapes([{ orig: r.exp.from, dest: r.exp.to, brush: 'green' }])
      }
      return
    }
    misses.current = 0
    beep(true)
    cg.current!.setAutoShapes([])
    syncBoard(cg.current!, d.chess, d.uc, false, [r.got!.from, r.got!.to])
    if (d.done()) {
      mark('good')
      setTurn(false)
      setDone(true)
      setSay({ text: s.why, cls: 'good' })
      return
    }
    setTurn(false)
    const mine = run.current
    later(600, () => {
      if (mine !== run.current) return
      const last = d.autoMoves().at(-1)!
      syncBoard(cg.current!, d.chess, d.uc, true, [last.from, last.to])
      setSay({ text: `The reply is ${last.san}. What next?`, cls: '' })
      setTurn(true)
    })
  }

  function choose(k: number) {
    if (s.kind !== 'choose' || done) return
    const o = s.options[k]
    beep(!!o.ok)
    setSay({ text: o.why, cls: o.ok ? 'good' : 'bad' })
    if (o.ok) {
      mark('good')
      setDone(true)
    } else {
      mark('bad')
      setTried((t) => [...t, k])
    }
  }

  function next() {
    if (i + 1 < steps.length) return begin(i + 1)
    finishLesson(history, skill.id)
    history.sessions.push({
      mode: 'lesson',
      at: new Date().toISOString(),
      cards: steps.length,
      good: results.filter((r) => r === 'good').length,
    })
    saveHistory(history)
    setOver(true)
  }

  useEffect(() => {
    ;(window as any).cmExpected = () => (drill.current && !drill.current.done() ? drill.current.expected() : null) // dev hook, pairs with cmMove
    begin(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const good = results.filter((r) => r === 'good').length
  if (over)
    return (
      <>
        <ModeHead title={skill.name} sub="Lesson finished" onExit={onExit} />
        <div className="scorecard">
          <div className="scoreN">{good} of {steps.length}</div>
          <p>right first time. Now use the idea in practice, where nobody tells you it’s there.</p>
          <button className="primary" autoFocus onClick={onExit}>Go to practice</button>
        </div>
      </>
    )
  return (
    <>
      <ModeHead title={skill.name} sub={`Step ${i + 1} of ${steps.length}`} onExit={onExit} />
      <div className="play">
        <div ref={wrap}>
          <Board size={520} onReady={(api) => (cg.current = api)} onMove={onMove} />
        </div>
        <div className="side lesson">
          <div className="dots" aria-hidden="true">
            {steps.map((_, k) => (
              <span key={k} className={'dot' + (results[k] ? ' ' + results[k] : '') + (k === i ? ' cur' : '')} />
            ))}
          </div>
          <p className="lede">{s.prompt}</p>
          {s.kind === 'find' && <p className="sub">{s.as} to move.</p>}
          {s.kind === 'choose' && (
            <div className="options">
              {s.options.map((o, k) => (
                <button
                  key={o.text}
                  className={done && o.ok ? 'right' : tried.includes(k) ? 'wrong' : ''}
                  disabled={done || tried.includes(k)}
                  onClick={() => choose(k)}
                >
                  {o.text}
                </button>
              ))}
            </div>
          )}
          <div className={'feedback ' + say.cls} role="status">{say.text}</div>
          {s.kind === 'find' && !done && (
            <MoveInput key={i} fen={() => drill.current?.chess.fen() ?? s.fen} disabled={!turn} onMove={onMove} />
          )}
          {done && (
            <div className="acts inline">
              <button className="primary" autoFocus onClick={next}>
                {i + 1 < steps.length ? 'Next step' : 'Finish the lesson'}
              </button>
              {s.kind === 'watch' && <button onClick={() => begin(i)}>Watch again</button>}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
