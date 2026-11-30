import { useEffect, useRef, useState } from 'react'
import { STATE_LABEL } from '../lib/impact'
import type { EffectState } from '../types'
import { EffectArrow, Key, Swatch } from './icons'

const STATES: EffectState[] = ['pos-long', 'pos-short', 'neg-short', 'neg-long', 'neutral']

/** A button that opens the key to the graph's colours and arrows. Closed by default. */
export function Legend() {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [open])

  return (
    <div className="legend" ref={root}>
      <button
        type="button"
        className="chip chip-tool"
        aria-expanded={open}
        aria-controls="legend-body"
        onClick={() => setOpen((o) => !o)}
      >
        <Key />
        Legend
      </button>
      {open && (
        <div id="legend-body" className="legend-pop" role="group" aria-label="How to read the graph">
          <ul className="legend-states">
            {STATES.map((s) => (
              <li key={s}>
                <Swatch state={s} />
                {STATE_LABEL[s]}
              </li>
            ))}
          </ul>
          <p className="legend-note">Solid lasts about 2 years. Dotted passes in about 3 months.</p>
          <ul className="legend-arrows">
            <li>
              <span className="legend-pair">
                <EffectArrow polarity="positive" horizon="long" state="pos-long" />
                <EffectArrow polarity="negative" horizon="long" state="neg-long" />
              </span>
              Up is a gain, down is a loss
            </li>
            <li>
              <span className="legend-pair">
                <EffectArrow polarity="positive" horizon="long" state="neutral" />
                <EffectArrow polarity="positive" horizon="short" state="neutral" />
              </span>
              Long arrow lasts, short arrow passes
            </li>
          </ul>
        </div>
      )}
    </div>
  )
}
