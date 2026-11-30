// Runs once per frame before everything else: advances the clocks, glides
// nodes to their layout positions, and fires rings as playback reaches each hit.

import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { Vector3 } from 'three'
import { EMBER, STATE_COLOR, stateAt, trailOf } from '../lib/impact'
import { GHOST_ID, playbackTime, useStore } from '../store'
import { emitBeacon, emitRing, live, RING_LIFE } from './live'

import { TINTS } from './Ground'

export const still =
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function Conductor() {
  const ref = useRef({
    layout: null as unknown,
    fadeAt: 0,
    playStart: 0,
    next: 0,
    lastT: -1,
    ambientAt: 1.2,
    focus: null as string | null,
    focusSoft: false,
    focusPlayback: null as unknown,
  })

  useFrame((state, dt) => {
    const st = useStore.getState()
    const r = ref.current
    live.time = state.clock.elapsedTime
    live.t = playbackTime()
    live.pixel = Math.max(2, Math.round(2 * state.viewport.dpr))

    // Glide every node towards where the layout wants it.
    const k = still ? 1 : 1 - Math.exp(-dt * 4.5)
    const seen = new Set<string>()
    for (const n of st.nodes) {
      const target = st.layout.pos.get(n.id)
      if (!target) continue
      seen.add(n.id)
      let cur = live.pos.get(n.id)
      if (!cur) {
        // A new node grows out of the node it answers to.
        // (or, once confirmed, takes over from the placeholder the user positioned).
        const from =
          (n.proposed ? live.pos.get(GHOST_ID) : undefined) ?? (n.parent ? live.pos.get(n.parent) : undefined)
        cur = from && !still ? from.clone() : new Vector3(target[0], target[1], target[2])
        live.pos.set(n.id, cur)
      }
      cur.x += (target[0] - cur.x) * k
      cur.y += (target[1] - cur.y) * k
      cur.z += (target[2] - cur.z) * k
    }
    for (const id of live.pos.keys()) if (!seen.has(id)) live.pos.delete(id)

    // Connections are rebuilt for a new layout; fade them back in once nodes have moved.
    if (st.layout !== r.layout) {
      r.layout = st.layout
      r.fadeAt = live.time
    }
    const x = Math.min(1, Math.max(0, (live.time - r.fadeAt - 0.35) / 0.7))
    live.edgeFade = still ? 1 : x * x * (3 - 2 * x)

    // The causal path through whichever unit is selected (or, failing that, hovered).
    const focus = st.selectedId ?? st.hoveredId
    const soft = !st.selectedId
    if (focus !== r.focus || soft !== r.focusSoft || st.playback !== r.focusPlayback) {
      r.focus = focus
      r.focusSoft = soft
      r.focusPlayback = st.playback
      const trail = focus && st.playback ? trailOf(st.playback, focus) : null
      live.trail = trail ? { ...trail, soft } : null
    }

    // Fire a ring for every hit the playback clock has just passed.
    const hits = st.playback?.hits ?? []
    if (st.playStart !== r.playStart) {
      r.playStart = st.playStart
      r.next = 0
      r.lastT = -1
    }
    const t = live.t
    if (t - r.lastT > 1.5) {
      // A jump (or a settled result): do not replay a burst of old rings.
      while (r.next < hits.length && hits[r.next].t <= t - 0.2) r.next++
    }
    while (r.next < hits.length && hits[r.next].t <= t) {
      const h = hits[r.next++]
      const p = live.pos.get(h.node)
      const node = st.nodes.find((n) => n.id === h.node)
      if (p && node) {
        // Every hit rings its own stratum and, smaller, the floor beneath it,
        // in the colour of the effect that caused it.
        emitRing(p, node.level, h.color, h.epicentre ? 1 : 0.25 + 0.6 * h.strength, true)
        if (h.epicentre) {
          // Where a change starts, a column of light climbs through the unit.
          emitBeacon(p, h.color)
          live.flash = 1
          live.flashColor.set(h.color)
        }
      }
    }
    r.lastT = t
    live.flash = Math.max(0, live.flash - dt * 0.75)

    // Idle rings, across the strata only. With a change on screen they come
    // from the units it touched, each in the colour that unit is showing, so
    // a ring always points at something affected. With nothing on screen a
    // random unit sends a faint ring in its stratum's hue now and then.
    if (!still && !st.playing && st.nodes.length && live.time > r.ambientAt) {
      const thinking = st.status === 'thinking'
      const touched = st.playback && !thinking ? [...st.playback.nodes.keys()] : []
      if (touched.length) {
        const id = touched[Math.floor(Math.random() * touched.length)]
        const n = st.nodes.find((x) => x.id === id)
        const p = n && live.pos.get(n.id)
        const fx = stateAt(st.playback!.nodes.get(id), live.t, st.view)
        if (n && p && fx !== 'idle') emitRing(p, n.level, STATE_COLOR[fx], 0.34, false)
        r.ambientAt = live.time + 0.9 + Math.random() * 1.3
      } else {
        const n = st.nodes[Math.floor(Math.random() * st.nodes.length)]
        const p = live.pos.get(n.id)
        if (p) emitRing(p, n.level, thinking ? EMBER : TINTS[n.level % TINTS.length], thinking ? 0.5 : 0.14, false)
        r.ambientAt = live.time + (thinking ? 0.22 : 3 + Math.random() * 3)
      }
    }

    while (live.rings.length && live.time - live.rings[0].born > RING_LIFE) live.rings.shift()
  })

  return null
}
