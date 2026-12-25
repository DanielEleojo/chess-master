import { useId, type ReactNode } from 'react'

export interface Choice<T> {
  value: T
  label: string
  note?: ReactNode // a second line under the label
  end?: ReactNode // set at the far right
  disabled?: boolean
}

// One pick from a few. Real radio buttons underneath, so the arrow keys and
// screen readers work without any code here.
export function Choices<T extends string | number>({ legend, options, value, onPick, inline = false }: {
  legend: string
  options: Choice<T>[]
  value: T
  onPick: (v: T) => void
  inline?: boolean // side by side, for two or three short labels
}) {
  const name = useId()
  return (
    <fieldset className={'choices' + (inline ? ' inline' : '')}>
      <legend>{legend}</legend>
      <div>
        {options.map((o) => (
          <label key={o.value} className={'choice' + (o.disabled ? ' off' : '')}>
            <input type="radio" name={name} checked={o.value === value} disabled={o.disabled} onChange={() => onPick(o.value)} />
            <span className="choicetext">
              {o.label}
              {o.note && <small>{o.note}</small>}
            </span>
            {o.end && <span className="choiceend">{o.end}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
