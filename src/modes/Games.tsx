import type { ReactNode } from 'react'
import { ModeHead } from '../components/ModeHead'
import { SCAN_N } from '../lib/gaps'
import { MILESTONES, type Milestone } from '../lib/recommend'
import { RUNGS } from '../lib/spar'

// The milestone ladder (018) drawn to scale: every rung from his next stop up
// to master, his marker where the rating actually lands. Rungs sit at even
// spacing — it's a ladder he climbs, not a linear rating axis. The first entry
// is the floor below the bottom milestone, so a sub-400 marker has somewhere
// to sit; it carries no tick of its own.
const LADDER = [MILESTONES[0] - 100, ...MILESTONES]

function Climb({ ms }: { ms: Milestone }) {
  const last = LADDER.length - 1
  let i = LADDER.findIndex((_, k) => k < last && ms.rating < LADDER[k + 1])
  if (i < 0) i = last - 1 // past the top rung — pin to the end
  const raw = (i + (ms.rating - LADDER[i]) / (LADDER[i + 1] - LADDER[i])) / last
  const pos = Math.min(100, Math.max(0, raw * 100))
  return (
    <section className="climb">
      <div className="climbnow">
        <span className="rating">{ms.rating}</span>
        <span className="eyebrow">{ms.timeClass}</span>
        {ms.trend !== 0 && (
          <span className={`trend${ms.trend < 0 ? ' down' : ''}`}>
            {ms.trend > 0 ? 'Up' : 'Down'} {Math.abs(ms.trend)} over your last 10 games
          </span>
        )}
      </div>
      <div className="rail">
        <span className="covered" style={{ width: `${pos}%` }} />
        <span className="marker" style={{ left: `${pos}%` }} />
        {MILESTONES.map((m, k) => {
          const at = `${((k + 1) / last) * 100}%`
          const kind = m === ms.next ? ' next' : k === MILESTONES.length - 1 ? ' last' : ''
          return (
            <span key={m}>
              <span className={`rung-tick${kind}`} style={{ left: at }} />
              <span className={`rung-label${kind}`} style={{ left: at }}>
                {m}
              </span>
              {kind && (
                <span className="rung-name" style={{ left: at }}>
                  {kind === ' next' ? 'next stop' : 'master'}
                </span>
              )}
            </span>
          )
        })}
      </div>
    </section>
  )
}

// Everything that works on his real games.
export function Games({ ms, unseen, analysed, own, rung, tactics, onOpen, onExit }: {
  ms: Milestone | null
  unseen: number
  analysed: number
  own: number
  rung: number
  tactics: number
  onOpen: (hash: string) => void
  onExit: () => void
}) {
  const row = (hash: string, name: string, what: ReactNode, stat: ReactNode) => (
    <button className="row" onClick={() => onOpen(hash)}>
      <span className="name">{name}</span>
      <span className="what">{what}</span>
      <span className="stat">{stat}</span>
    </button>
  )
  return (
    <>
      <ModeHead title="Your games" sub="Your rating, your mistakes, and what to fix next" onExit={onExit} />
      {ms && <Climb ms={ms} />}
      <div className="ledger">
        {row('analysis', 'Game analysis', 'Stockfish checks your real games for mistakes',
          <>{unseen > 0 && <span className="new">{unseen} new, </span>}<b>{analysed}</b> analysed</>)}
        {row('nextrung', 'Next rung', `What your last ${SCAN_N} games are missing for ${ms ? ms.next : 'the next rating'}`,
          ms ? <><b>{ms.next - ms.rating}</b> points to go</> : 'no rating yet')}
        {row('puzzles', 'Mixed tactics', 'Your own mistakes first, then puzzles from your openings',
          <><b>{own}</b> of yours, {tactics} more</>)}
        {row('play', 'Play a line', 'The computer plays the other side of your opening, then the game goes on', '')}
        {row('spar', 'Sparring', 'Play a Stockfish weak enough to beat',
          <>level <b>{rung + 1}</b> of {RUNGS.length}, {RUNGS[rung].name.toLowerCase()}</>)}
        {row('discover', 'Openings to learn', 'Openings your games reach that you have no answer for', '')}
      </div>
    </>
  )
}
