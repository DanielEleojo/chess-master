import { useState } from 'react'
import { Diagram } from '../components/Diagram'
import type { Progress, State } from '../lib/mastery'
import { FAMILIES, SKILLS, skillById } from '../lib/skills'

const WORD: Record<State, string> = { new: '', learning: 'Learning', mastered: 'Mastered' }

// Every idea by name, beside one board. The board shows the next idea until
// another one is pointed at or focused.
export function Ideas({ states, next, games, onOpen }: {
  states: Record<string, Progress>
  next: string | null
  games: string // the line beside "Your games"
  onOpen: (hash: string) => void
}) {
  const [picked, setPicked] = useState<string | null>(null)
  const shown = skillById(picked ?? next ?? '') ?? SKILLS[0]
  return (
    <nav className="ideas" aria-label="Ideas">
      <button className="stage" onClick={() => onOpen('skill/' + shown.id)}>
        <Diagram fen={shown.fen} flip={/^(caro-kann|slav|bad-openings)$/.test(shown.id)} />
        <span className="stagename">{shown.name}</span>
        <span className="stageblurb">{shown.blurb}</span>
      </button>
      <div>
        <div className="families">
          {FAMILIES.map((f) => (
            <section key={f.id} aria-label={f.name}>
              <h2>{f.name}</h2>
              {SKILLS.filter((s) => s.family === f.id).map((s) => {
                const st = states[s.id].state
                return (
                  <button
                    key={s.id}
                    className={`idea ${st}${s.id === next ? ' next' : ''}${s.id === shown.id ? ' on' : ''}`}
                    onPointerEnter={() => setPicked(s.id)}
                    onFocus={() => setPicked(s.id)}
                    onClick={() => onOpen('skill/' + s.id)}
                  >
                    {s.name}
                    <span className="ideastate">{s.id === next ? 'Start here next' : WORD[st]}</span>
                  </button>
                )
              })}
            </section>
          ))}
        </div>
        <div className="doors">
          <button onClick={() => onOpen('play')}>
            <b>Play a line</b>
            <span>Take an opening into a real game against the computer</span>
          </button>
          <button onClick={() => onOpen('games')}>
            <b>Your games</b>
            <span>{games[0].toUpperCase() + games.slice(1)}</span>
          </button>
        </div>
      </div>
    </nav>
  )
}
