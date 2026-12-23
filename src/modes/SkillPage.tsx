import { Diagram } from '../components/Diagram'
import { ModeHead } from '../components/ModeHead'
import type { LessonFile } from '../lib/lessons'
import type { Progress } from '../lib/mastery'
import { FAMILIES, neighbours, type Skill } from '../lib/skills'

const TITLE = { new: 'Not started', learning: 'Learning', mastered: 'Mastered' }

// One idea: what it is, what is left to do, the ways to practise it, and where
// it leads. Openings with lines of their own get OpeningBook instead.
export function SkillPage({ skill, prog, lessons, cards, onOpen, onExit }: {
  skill: Skill
  prog: Progress
  lessons: LessonFile
  cards: number // puzzles that practise this skill
  onOpen: (hash: string) => void
  onExit: () => void
}) {
  const steps = lessons.lessons[skill.id]?.length ?? 0
  const outs = lessons.playouts[skill.id] ?? []
  const acts: { hash: string; name: string; what: string }[] = []
  if (steps)
    acts.push({ hash: `lesson/${skill.id}`, name: prog.lesson ? 'Repeat the lesson' : 'Start the lesson', what: `${steps} short steps on the board` })
  if (skill.traps) acts.push({ hash: 'traps', name: 'Deal the trap cards', what: 'find the reply that punishes' })
  if (cards) acts.push({ hash: `practice/${skill.id}`, name: 'Solve puzzles', what: `${cards} positions with this idea` })
  outs.forEach((p, i) => acts.push({ hash: `playout/${skill.id}/${i}`, name: `Play it out: ${p.name.toLowerCase()}`, what: `${p.goal} against full-strength Stockfish` }))
  const lead = prog.lesson && acts.length > 1 ? 1 : 0

  return (
    <>
      <ModeHead title={skill.name} sub={FAMILIES.find((f) => f.id === skill.family)!.name} onExit={onExit} />
      <div className="skillpage">
        <Diagram fen={skill.fen} flip={/^(caro-kann|slav|bad-openings)$/.test(skill.id)} />
        <div>
          <p className="lede">{skill.blurb}</p>
          <p className={'progressline ' + prog.state}>
            <b>{TITLE[prog.state]}.</b> {prog.todo && `To master it: ${prog.todo}.`}
          </p>
          {acts.length ? (
            <div className="acts">
              {acts.map((a, i) => (
                <button key={a.hash} className={i === lead ? 'primary' : ''} onClick={() => onOpen(a.hash)}>
                  <b>{a.name}</b>
                  <span>{a.what}</span>
                </button>
              ))}
            </div>
          ) : (
            <p>This lesson isn’t written yet. The linked ideas below are the closest place to start.</p>
          )}
        </div>
      </div>
      <h3 className="linkhead">Connected ideas</h3>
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
