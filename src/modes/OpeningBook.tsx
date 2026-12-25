import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { Api } from 'chessground/api'
import { Board, syncBoard } from '../components/Board'
import { ModeHead } from '../components/ModeHead'
import type { FullGame } from '../lib/analyze'
import { allNodes, buildBook, exits, label, lineState, openingSans, transposer, trapsFor, walkGame, type BookNode } from '../lib/book'
import { sanUpto } from '../lib/drill'
import type { History } from '../lib/history'
import { moveKey, type LearnData } from '../lib/learn'
import type { Progress } from '../lib/mastery'
import type { Line } from '../lib/pgn'
import { neighbours, type Skill } from '../lib/skills'

const TITLE = { new: 'Not started', learning: 'Learning', mastered: 'Mastered' }
const SHOWN = 4 // exits listed per side; the rest are rarer
const reached = (n: BookNode) => 'after ' + sanUpto(n.lines[0], n.ply)
// the authored notes name the traps file; on this page the traps are a list
const plain = (note: string) => note.replace('traps.pgn', 'the traps below')
const times = (n: number) => `${n} game${n === 1 ? '' : 's'}`
const keyAt = (l: Line, ply: number) => l.moves.slice(0, ply).map((m) => m.san).join(' ')

// One opening on one page: its lines as a tree beside a board that follows
// along, where his own games leave it, the plan, its traps and its tactics.
export function OpeningBook({ skill, prog, all, lines, traps, games, user, history, learn, cards, onDrill, onOpen, onExit }: {
  skill: Skill
  prog: Progress
  all: Line[] // the whole repertoire, which is what a play link counts through
  lines: Line[] // this system's only
  traps: Line[]
  games: FullGame[]
  user: string
  history: History
  learn: LearnData
  cards: number // puzzles from this opening
  onDrill: (line?: string) => void // deal this line first
  onOpen: (hash: string) => void
  onExit: () => void
}) {
  const white = lines[0].trainAs === 'White'
  const { root, nodes, mine, theirs, tricks } = useMemo(() => {
    const root = buildBook(lines)
    const deepest = Math.max(...lines.map((l) => l.moves.length)) + 1
    const transpose = transposer(root)
    for (const g of games)
      if (g.rules === 'chess' && (g.white.username.toLowerCase() === user) === white)
        walkGame(root, openingSans(g.pgn, deepest), transpose)
    const out = exits(root, white ? 'w' : 'b')
    return {
      root,
      nodes: new Map(allNodes(root).map((n) => [n.key, n])),
      mine: out.filter((e) => e.mine).slice(0, SHOWN),
      theirs: out.filter((e) => !e.mine).slice(0, SHOWN),
      tricks: trapsFor(root, traps),
    }
  }, [lines, traps, games, user, white])

  // Where the board is: a line (or trap) and how many of its moves are played.
  const [at, setAt] = useState(() => {
    for (const line of lines) {
      const ply = line.moves.findIndex((m) => m.after.split(' ')[0] === skill.fen.split(' ')[0]) + 1
      if (ply) return { line, ply }
    }
    return { line: lines[0], ply: 1 }
  })
  const cg = useRef<Api | null>(null)
  const here = keyAt(at.line, at.ply)
  const move = at.ply ? at.line.moves[at.ply - 1] : null
  const spot = nodes.get(here)
  const isTrap = !lines.includes(at.line)

  // The tree and lists can sit well below the board, so bring it back into view.
  const boardBox = useRef<HTMLDivElement>(null)
  const jump = (next: (a: { line: Line; ply: number }) => { line: Line; ply: number }) => {
    setAt(next)
    boardBox.current?.scrollIntoView({ block: 'nearest' })
  }
  const show = (n: BookNode) => jump((a) => ({ line: n.lines.includes(a.line) ? a.line : n.lines[0], ply: n.ply }))
  const step = (d: number) => setAt((a) => ({ ...a, ply: Math.max(0, Math.min(a.line.moves.length, a.ply + d)) }))

  useEffect(() => {
    const chess = new Chess(move?.after)
    // moves can be played on the board too: a book move follows its branch
    syncBoard(cg.current!, chess, chess.turn(), true, move && [move.from, move.to])
  }, [at, move])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key === 'ArrowLeft') step(-1)
      else if (e.key === 'ArrowRight') step(1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function onMove(from: string, to: string) {
    const next = at.line.moves[at.ply]
    const kid = spot?.kids.find((k) => k.move!.from === from && k.move!.to === to)
    if (next?.from === from && next.to === to) step(1)
    else if (kid) show(kid)
    else setAt((a) => ({ ...a })) // not in the book: put the piece back
  }

  const teach = move && plain(learn.lines[at.line.name]?.[moveKey(at.ply - 1, move.san)] ?? '')
  const why = move && plain(at.line.comments[move.after] ?? '')
  const elsewhere = spot && spot.ply > 0 ? Object.entries(spot.left).sort((a, b) => b[1] - a[1]).slice(0, 3) : []
  const myTurn = (at.ply % 2 === 0) === white

  return (
    <>
      <ModeHead title={skill.name} sub={skill.blurb} onExit={onExit} />
      <div className="play book">
        <div>
          <div ref={boardBox} className="boardbox">
            <Board
              onReady={(api) => {
                cg.current = api
                api.set({ orientation: white ? 'white' : 'black' })
              }}
              onMove={onMove}
            />
          </div>
          <div className="stepper">
            <button onClick={() => step(-1)} disabled={!at.ply}>Back</button>
            <button onClick={() => step(1)} disabled={at.ply >= at.line.moves.length}>Next move</button>
            <span>{at.line.name}</span>
          </div>
          <div className="booknote" aria-live="polite">
            <h2>{move ? label(at.ply, move.san) : 'Starting position'}</h2>
            {why && <p>{why[0].toUpperCase() + why.slice(1)}.</p>}
            {teach && <p className="dim">{teach}</p>}
            {!isTrap && elsewhere.length > 0 && (
              <p className="dim">
                {myTurn ? 'From here you have also played ' : 'Not in your book from here: '}
                {elsewhere.map(([san, n]) => `${label(at.ply + 1, san)} (${times(n)})`).join(', ')}.
              </p>
            )}
          </div>
        </div>
        <div>
          <p className={'progressline ' + prog.state}>
            <b>{TITLE[prog.state]}.</b> {prog.todo && `To master it: ${prog.todo}.`}
          </p>
          <div className="acts inline">
            <button className="primary" onClick={() => onDrill()}>Drill these lines</button>
            <button onClick={() => onOpen(isTrap ? 'play' : `play/${all.findIndex((l) => l.name === at.line.name)}`)}>Play this line</button>
            {cards > 0 && <button onClick={() => onOpen(`practice/${skill.id}`)}>Solve {cards} puzzles</button>}
          </div>
          <h2 className="linkhead">Your lines</h2>
          <ul className="tree">
            {root.kids.map((k) => (
              <Branch key={k.key} from={k} here={isTrap ? '' : here} line={at.line} history={history} onShow={show} onLine={(line) => jump(() => ({ line, ply: line.moves.length }))} />
            ))}
          </ul>
        </div>
      </div>

      {(mine.length > 0 || theirs.length > 0) && (
        <div className="briefs two">
          <section>
            <h2>Where you leave your book</h2>
            {mine.length ? mine.map((e) => (
              <button key={e.node.key + e.san} className="exit" onClick={() => show(e.node)}>
                <span>You played <b>{label(e.node.ply + 1, e.san)}</b>, your book says <b>{e.node.kids.map((k) => label(k.ply, k.move!.san)).join(' or ')}</b><small>{reached(e.node)}</small></span>
                <span className="bad">{times(e.games)}</span>
              </button>
            )) : <p>Your games follow your lines. Nothing repeats.</p>}
          </section>
          <section>
            <h2>Replies you have no answer for</h2>
            {theirs.length ? theirs.map((e) => (
              <button key={e.node.key + e.san} className="exit" onClick={() => show(e.node)}>
                <span><b>{label(e.node.ply + 1, e.san)}</b><small>{reached(e.node)}</small></span>
                <span>{times(e.games)}</span>
              </button>
            )) : <p>Your book covers every reply you have met twice.</p>}
          </section>
        </div>
      )}

      {learn.systems[skill.system!] && (
        <div className="briefs">
          <section><h2>Plans</h2><p>{learn.systems[skill.system!].plans}</p></section>
          <section><h2>Pawn breaks</h2><p>{learn.systems[skill.system!].pawnBreaks}</p></section>
          <section><h2>Key squares</h2><p>{learn.systems[skill.system!].keySquares}</p></section>
        </div>
      )}

      {tricks.length > 0 && (
        <>
          <h2 className="linkhead">Traps in this opening</h2>
          <div className="ledger">
            {tricks.map((t) => (
              <button
                key={t.name}
                className={'row' + (t === at.line ? ' active' : '')}
                onClick={() => jump(() => ({ line: t, ply: t.moves.length }))}
              >
                <span className="name">{t.name}</span>
                <span className="what">{t.trainAs !== lines[0].trainAs && 'Watch for this one: '}{sanUpto(t, 6)}</span>
              </button>
            ))}
          </div>
          <button onClick={() => onOpen(`traps/${skill.id}`)}>Practise these traps</button>
        </>
      )}

      <h2 className="linkhead">Connected ideas</h2>
      <div className="ledger">
        {neighbours(skill.id).map(({ skill: s, why }) => (
          <button key={s.id} className="row" onClick={() => onOpen('skill/' + s.id)}>
            <span className="name">{s.name}</span>
            <span className="what">{why}</span>
          </button>
        ))}
      </div>
    </>
  )
}

// Moves run on until the book has to choose; then each choice is its own item.
function Branch({ from, here, line, history, onShow, onLine }: {
  from: BookNode
  here: string
  line: Line
  history: History
  onShow: (n: BookNode) => void
  onLine: (l: Line) => void
}) {
  const run = [from]
  let end = from
  while (end.kids.length === 1 && !end.ends.length) run.push((end = end.kids[0]))
  return (
    <li>
      <span className="run">
        {run.map((n, i) => (
          <button
            key={n.key}
            className={'mv' + (n.key === here ? ' cur' : '')}
            aria-current={n.key === here || undefined}
            onClick={() => onShow(n)}
          >
            {i > 0 && n.ply % 2 === 0 ? n.move!.san : label(n.ply, n.move!.san)}
          </button>
        ))}
      </span>
      {end.ends.map((l) => {
        const s = lineState(history.lines[l.name])
        return (
          <button key={l.name} className={'lineend' + (l === line ? ' on' : '')} onClick={() => onLine(l)}>
            <span>{l.name}</span>
            <span className={s.weak ? 'bad' : ''}>{s.text}</span>
          </button>
        )
      })}
      {end.kids.length > 0 && (
        <ul>
          {end.kids.map((k) => (
            <Branch key={k.key} from={k} here={here} line={line} history={history} onShow={onShow} onLine={onLine} />
          ))}
        </ul>
      )}
    </li>
  )
}
