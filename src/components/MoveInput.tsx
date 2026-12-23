import { useState } from 'react'
import { Chess } from 'chess.js'

// The board is mouse and touch only, so this is how a move gets played from the
// keyboard: type it the way it's written, "Rd8" or "Qxh7+".
export function MoveInput({ fen, disabled, onMove }: {
  fen: () => string
  disabled: boolean
  onMove: (from: string, to: string) => void
}) {
  const [text, setText] = useState('')
  const [bad, setBad] = useState(false)
  return (
    <form
      className="moveinput"
      onSubmit={(e) => {
        e.preventDefault()
        try {
          const m = new Chess(fen()).move(text.trim())
          setText('')
          setBad(false)
          onMove(m.from, m.to)
        } catch {
          setBad(true)
        }
      }}
    >
      <label>
        Or type a move
        <input
          value={text}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={bad}
          onChange={(e) => (setText(e.target.value), setBad(false))}
        />
      </label>
      <button disabled={disabled || !text.trim()}>Play</button>
      {bad && <span className="bad" role="alert">That isn’t a legal move here. Try a form like Nf3 or Qxh7.</span>}
    </form>
  )
}
