// Per-frame scene state that lives outside React: animated node positions,
// the rings currently spreading, and the playback clock. Components read and
// write it inside useFrame so nothing re-renders at 60 fps.

import { Color, Vector3 } from 'three'
import type { Trail } from '../lib/impact'

export interface Ring {
  pos: Vector3
  level: number
  born: number
  color: Color
  strength: number
  /** Whether the ring also shows on the floor beneath the unit. */
  far: boolean
}

export interface Beacon {
  pos: Vector3
  born: number
  color: Color
}

export const live = {
  /** Scene clock, seconds. */
  time: 0,
  /** Playback time, seconds; -1 when no change is active. */
  t: -1,
  /** Current (animated) position of every node. */
  pos: new Map<string, Vector3>(),
  rings: [] as Ring[],
  /** 0-1, swells and dies away after an epicentre strike. */
  flash: 0,
  /** Colour of the change that caused the swell. */
  flashColor: new Color('#ff7a3c'),
  /**
   * The causal path through the unit in focus, while a change is on screen.
   * `soft` when the unit is only hovered: other paths dim less than for a selection.
   */
  trail: null as (Trail & { soft: boolean }) | null,
  /** Columns of light standing on the units a change started at. */
  beacons: [] as Beacon[],
  /** 0-1, connections fade out and back in when the layout changes. */
  edgeFade: 0,
  /** Device pixels per halftone cell. */
  pixel: 3,
}

export function emitRing(pos: Vector3, level: number, color: string, strength: number, far = true) {
  live.rings.push({ pos: pos.clone(), level, born: live.time, color: new Color(color), strength, far })
  if (live.rings.length > 40) live.rings.splice(0, live.rings.length - 40)
}

export function emitBeacon(pos: Vector3, color: string) {
  live.beacons.push({ pos: pos.clone(), born: live.time, color: new Color(color) })
  if (live.beacons.length > 6) live.beacons.shift()
}

export const RING_LIFE = 5
export const BEACON_LIFE = 3.6
