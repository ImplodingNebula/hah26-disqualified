// Projects node and stratum positions to the screen and moves their DOM
// labels there, reveals each node's arrows as its effects land, and keeps
// names from printing over each other.

import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { MathUtils, Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import { hitTime, stateAt } from '../lib/impact'
import { nodeRadius } from '../lib/layout'
import { useStore } from '../store'
import type { Link } from '../types'
import { DROP } from './Ground'
import { levelEls, nodeEls } from './labelEls'
import { live } from './live'

const v = new Vector3()
const right = new Vector3()
/** How far each kind of body (with its orbit) reaches beyond its nominal radius. */
const REACH: Record<string, number> = { team: 1, department: 1.5, executive: 1.75 }

function setData(el: HTMLElement, key: string, value: string) {
  if (el.dataset[key] !== value) el.dataset[key] = value
}

interface Entry {
  el: HTMLDivElement
  x: number
  y: number
  r: number
  w: number
  h: number
  prio: number
}
interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

// Measured size of each name, refreshed now and then in case the font loads late.
const sizes = new WeakMap<HTMLElement, { w: number; h: number; at: number }>()
function nameSize(el: HTMLElement, now: number) {
  let s = sizes.get(el)
  if (!s || now - s.at > 4) {
    const name = el.lastElementChild as HTMLElement | null
    s = { w: name?.offsetWidth ?? 80, h: name?.offsetHeight ?? 14, at: now + Math.random() }
    sizes.set(el, s)
  }
  return s
}

const widths = new WeakMap<HTMLElement, { w: number; at: number }>()
function stratumWidth(el: HTMLElement, now: number) {
  let s = widths.get(el)
  if (!s || now - s.at > 4) {
    s = { w: el.offsetWidth, at: now }
    widths.set(el, s)
  }
  return s.w
}

const overlaps = (a: Box, list: Box[]) =>
  list.some((b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0)

export function LabelProjector() {
  const cache = useRef({ id: null as string | null, links: null as Link[] | null, near: null as Set<string> | null })

  useFrame(({ camera, size }) => {
    const st = useStore.getState()
    const cam = camera as PerspectiveCamera
    const focal = size.height / (2 * Math.tan(MathUtils.degToRad(cam.fov) / 2))
    const camDist = cam.position.length()

    const c = cache.current
    if (c.id !== st.selectedId || c.links !== st.links) {
      c.id = st.selectedId
      c.links = st.links
      c.near = null
      if (st.selectedId) {
        c.near = new Set([st.selectedId])
        for (const l of st.links) {
          if (l.a === st.selectedId) c.near.add(l.b)
          if (l.b === st.selectedId) c.near.add(l.a)
        }
      }
    }

    const entries: Entry[] = []
    // Node bodies and their arrows are obstacles: no name may print over them.
    const taken: Box[] = []
    for (const n of st.nodes) {
      const el = nodeEls.get(n.id)
      const p = live.pos.get(n.id)
      if (!el || !p) continue
      v.copy(p).applyMatrix4(cam.matrixWorldInverse)
      const depth = -v.z
      if (depth < 0.5) {
        setData(el, 'on', '0')
        continue
      }
      v.applyMatrix4(cam.projectionMatrix)
      const x = (v.x * 0.5 + 0.5) * size.width
      const y = (-v.y * 0.5 + 0.5) * size.height
      const r = (nodeRadius(n) * (REACH[n.kind] ?? 1) * focal) / depth
      el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`
      el.style.setProperty('--r', `${r.toFixed(1)}px`)
      el.style.zIndex = String(2000 - Math.round(depth * 10))

      const imp = st.playback?.nodes.get(n.id)
      let hits = 0
      if (imp) for (const e of imp.effects) if (live.t >= hitTime(e.hop)) hits++
      const selected = st.selectedId === n.id
      const hovered = st.hoveredId === n.id
      // With a causal path selected, only the units on it keep their labels.
      const tr = live.trail
      const dim = tr ? !tr.soft && !tr.nodes.has(n.id) : !!c.near && !c.near.has(n.id)
      const step = tr?.nodes.get(n.id)
      setData(el, 'step', step ? String(step) : '')

      // Team names on the far side step back unless that team is in play.
      const far = MathUtils.clamp((depth - camDist + 2) / 9, 0, 1)
      const loud = hits > 0 || selected || hovered || !!n.proposed
      const drop = loud ? 0.1 : n.kind === 'team' ? 0.78 : 0.3
      // With a change on screen, names of units it does not touch step back.
      const away = !!st.playback && !imp && !loud
      el.style.setProperty('--fade', ((1 - drop * far) * (away ? 0.42 : 1)).toFixed(2))

      setData(el, 'on', '1')
      setData(el, 'hits', String(hits))
      setData(el, 'state', stateAt(imp, live.t, st.view))
      setData(el, 'sel', selected ? '1' : '0')
      setData(el, 'dim', dim ? '1' : '0')
      if (dim) continue
      taken.push({ x0: x - r, x1: x + r, y0: y - r, y1: y + r })
      if (hits > 0) taken.push({ x0: x + r * 0.8 + 4, x1: x + r * 0.8 + 6 + hits * 16, y0: y - 30, y1: y + r * 0.5 + 4 })

      const base = n.kind === 'team' ? 10 : n.kind === 'department' ? 40 : 45
      const prio = selected
        ? 100
        : hovered
          ? 90
          : n.proposed
            ? 80
            : (hits > 0 ? 50 + 20 * (imp?.strength ?? 0) : base) - far * 8 - (dim ? 60 : 0) - (away ? 35 : 0)
      // At rest only the nearer teams are named; the rest appear on hover, selection or when hit.
      if (n.kind === 'team' && !loud && (far > 0.3 || away)) {
        setData(el, 'name', '0')
        continue
      }
      const s = nameSize(el, live.time)
      entries.push({ el, x, y, r, w: s.w, h: s.h, prio })
    }

    // Each stratum's name sits at the left-most point of its rim.
    right.setFromMatrixColumn(cam.matrixWorld, 0)
    right.y = 0
    right.normalize()
    st.layout.levelY.forEach((ly, i) => {
      const el = levelEls.get(i)
      if (!el) return
      v.copy(right).multiplyScalar(-st.layout.discR[i])
      v.y = ly - DROP
      v.project(cam)
      // Never let the name slide under the past-changes rail.
      const edge = size.width >= 1000 ? (st.railOpen ? 312 : 52) + 26 : 8
      const natural = (v.x * 0.5 + 0.5) * size.width
      const w = stratumWidth(el, live.time)
      const x = Math.max(natural, edge + w)
      const y = (-v.y * 0.5 + 0.5) * size.height
      el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-100%,-50%)`
      // Pushed far inwards it would sit on top of the nodes, so it steps out instead.
      const shown = x - natural <= 24
      setData(el, 'on', shown ? '1' : '0')
      // A level name is an obstacle too: node names route around it.
      if (shown) taken.push({ x0: x - w - 4, x1: x + 2, y0: y - 9, y1: y + 9 })
    })

    // Most important names claim their space first. A name that would print
    // over another tries the other side of its node, then steps aside.
    entries.sort((a, b) => b.prio - a.prio)
    // Names stay inside the free column between the side panels.
    const wide = size.width >= 1000
    const lo = wide ? (st.railOpen ? 312 : 52) + 14 : 0
    const hi = size.width - (wide && (st.selectedId || st.record || st.placing) ? 420 + 14 : 0)
    for (const e of entries) {
      const half = e.w / 2 + 2
      const tall = e.h / 2 + 1
      const spots: [string, Box][] = [
        ['below', { x0: e.x - half, x1: e.x + half, y0: e.y + e.r + 4, y1: e.y + e.r + 6 + e.h }],
        ['above', { x0: e.x - half, x1: e.x + half, y0: e.y - e.r - 6 - e.h, y1: e.y - e.r - 4 }],
        ['left', { x0: e.x - e.r - 8 - e.w, x1: e.x - e.r - 5, y0: e.y - tall, y1: e.y + tall }],
        ['right', { x0: e.x + e.r + 5, x1: e.x + e.r + 8 + e.w, y0: e.y - tall, y1: e.y + tall }],
      ]
      // The selected, hovered or proposed node is always named, in the first free spot or below.
      const spot =
        spots.find(([, box]) => box.x0 >= lo && box.x1 <= hi && !overlaps(box, taken)) ??
        (e.prio >= 80 ? spots[0] : undefined)
      if (spot) {
        taken.push(spot[1])
        setData(e.el, 'pos', spot[0])
        setData(e.el, 'name', '1')
      } else {
        setData(e.el, 'name', '0')
      }
    }
  })

  return null
}
