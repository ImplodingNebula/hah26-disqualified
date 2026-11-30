// Drawn icons. One stroke weight, round caps, no fills unless noted.

import type { EffectState, Horizon, Polarity } from '../types'

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false" {...stroke}>
      <path d={d} />
    </svg>
  )
}

export const ChevronLeft = () => <Icon d="M10 3 5 8l5 5" />
export const ChevronRight = () => <Icon d="M6 3l5 5-5 5" />
export const Close = () => <Icon d="M4 4l8 8M12 4l-8 8" />
export const Replay = () => <Icon d="M3.2 8a4.8 4.8 0 1 0 1.5-3.5M3 2.6v3.2h3.2" />
export const Key = () => <Icon d="M2.5 4.5h4M2.5 8h4M2.5 11.5h4M9.5 4.5h4M9.5 8h4M9.5 11.5h4" />
export const ArrowRight = () => <Icon d="M3 8h10M9 4l4 4-4 4" />

// Direction marks for the relationships list: up the chain, into this unit,
// out of this unit, and down the chain.
export const RelUp = () => <Icon d="M8 13V3.5M4 7.5l4-4 4 4" size={14} />
export const RelIn = () => <Icon d="M2 8h7.5M6.5 5l3 3-3 3M13 3.5v9" size={14} />
export const RelOut = () => <Icon d="M3 3.5v9M6 8h8M11 5l3 3-3 3" size={14} />
export const RelDown = () => <Icon d="M8 3v9.5M4 8.5l4 4 4-4" size={14} />

/** The wordmark's companion: an epicentre with two rings, filled with the heat gradient. */
export function BrandMark() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none">
      <defs>
        <linearGradient id="brand-heat" x1="2" y1="4" x2="22" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffc24d" />
          <stop offset="0.55" stopColor="#ff7a3c" />
          <stop offset="1" stopColor="#e2557f" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="3" fill="url(#brand-heat)" />
      <circle cx="12" cy="12" r="6.6" stroke="url(#brand-heat)" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="10.4" stroke="url(#brand-heat)" strokeWidth="1.1" opacity="0.55" />
    </svg>
  )
}

/**
 * The effect arrow. Up is a gain, down is a loss; a long shaft lasts about
 * two years, a short one about three months.
 */
export function EffectArrow({
  polarity,
  horizon,
  state,
}: {
  polarity: Polarity
  horizon: Horizon
  state?: EffectState
}) {
  const tip = horizon === 'long' ? 3 : 15
  const d = `M7 28V${tip}M2.5 ${tip + 4.5} 7 ${tip}l4.5 4.5`
  return (
    <svg
      className="fx-arrow"
      data-state={state}
      width="14"
      height="31"
      viewBox="0 0 14 31"
      aria-hidden="true"
      focusable="false"
      {...stroke}
      strokeWidth={2}
    >
      <path d={d} transform={polarity === 'negative' ? 'rotate(180 7 15.5)' : undefined} />
    </svg>
  )
}

/** State swatch: solid for lasting effects, halftone dots for temporary ones. */
export function Swatch({ state }: { state: EffectState }) {
  return <span className="swatch" data-state={state} aria-hidden="true" />
}

/** Rings spreading from a point, shown while a prediction is being worked out. */
export function Thinking({ label }: { label: string }) {
  return (
    <span className="thinking" role="status">
      <span className="thinking-rings" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {label}
    </span>
  )
}
