import { useEffect, type ReactNode } from 'react'

// One heading for every page: the way back, the name, and what it is.
export function ModeHead({ title, sub, right, onExit }: {
  title: string
  sub?: ReactNode
  right?: ReactNode
  onExit: () => void
}) {
  useEffect(() => {
    document.title = `${title} | Chess Master`
    return () => void (document.title = 'Chess Master')
  }, [title])
  return (
    <div className="modehead">
      <button className="back" onClick={onExit} aria-label="Back">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M10 2.5 4.5 8l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.75" />
        </svg>
      </button>
      <div className="grow">
        <h1>{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {right}
    </div>
  )
}
