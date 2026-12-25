import { useEffect, useRef } from 'react'

// The game so far in two columns, the way a scoresheet is written.
export function MoveList({ sans, bookPlies = 0 }: { sans: string[]; bookPlies?: number }) {
  const box = useRef<HTMLOListElement>(null)
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight })
  }, [sans.length])
  if (!sans.length) return null
  const cell = (i: number) => sans[i] && <span className={i < bookPlies ? 'inbook' : ''}>{sans[i]}</span>
  return (
    <ol ref={box} className="scoresheet" aria-label="Moves played" tabIndex={0}>
      {Array.from({ length: Math.ceil(sans.length / 2) }, (_, k) => (
        <li key={k}>
          <span className="no">{k + 1}</span>
          {cell(k * 2)}
          {cell(k * 2 + 1)}
        </li>
      ))}
    </ol>
  )
}
