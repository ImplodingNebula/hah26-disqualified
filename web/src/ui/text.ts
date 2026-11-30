// Small wording helpers shared by the panels.

import { useEffect, useState } from 'react'
import type { Health, NodeKind } from '../types'

const PROVIDERS: Record<string, string> = {
  gemini: 'Gemini',
  openai: 'OpenAI',
  anthropic: 'Claude',
  ollama: 'Ollama',
}

export function providerName(provider: string | undefined): string {
  if (!provider) return 'the model'
  return PROVIDERS[provider.toLowerCase()] ?? provider.charAt(0).toUpperCase() + provider.slice(1)
}

/** True when live predictions can run, not only saved ones. */
export const isLive = (health: Health | null) => !!health && health.configured

/** "new-team" -> "New team". */
export function categoryLabel(category: string): string {
  const words = category.replace(/-/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function kindNoun(kind: NodeKind): string {
  if (kind === 'executive') return 'office'
  return kind
}

export const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function strengthWord(strength: number): string {
  if (strength < 0.34) return 'Slight'
  if (strength < 0.67) return 'Moderate'
  return 'Strong'
}

const reduced = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Counts from zero up to `target` whenever `key` changes. Jumps straight there under reduced motion. */
export function useCountUp(target: number, key: string, ms = 950): number {
  const [value, setValue] = useState(reduced() ? target : 0)
  useEffect(() => {
    if (reduced()) {
      setValue(target)
      return
    }
    let raf = 0
    const t0 = performance.now()
    const tick = (now: number) => {
      const x = Math.min(1, (now - t0) / ms)
      setValue(target * (1 - Math.pow(1 - x, 3)))
      if (x < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, key, ms])
  return value
}
