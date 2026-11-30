// Connections between nodes. Reports-to links drop between strata as faint
// solid lines; dependencies are arcs whose dashes drift from source to target.
// During playback a pulse runs along the connection that carried an effect,
// and the connection stays lit in that effect's colour.

import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  AdditiveBlending,
  Color,
  CubicBezierCurve3,
  QuadraticBezierCurve3,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
} from 'three'
import type { Curve } from 'three'
import { BONE } from '../lib/impact'

import type { Vec3 } from '../lib/layout'
import { useStore } from '../store'
import type { Link } from '../types'
import { still } from './Conductor'
import { EDGE_FRAG, EDGE_VERT } from './glsl'
import { TINTS } from './Ground'

/** Colour of a dependency at rest: pale lilac, so it sits behind the stratum hues. */
const DEPENDENCY = '#cdbfe8'
import { live } from './live'

function curveFor(a: Vec3, b: Vec3, hier: boolean): Curve<Vector3> {
  const pa = new Vector3(...a)
  const pb = new Vector3(...b)
  const dy = pa.y - pb.y
  if (hier && Math.abs(dy) > 0.5) {
    // An S-shaped drop from the parent to the child below it.
    return new CubicBezierCurve3(
      pa,
      new Vector3(pa.x, pa.y - dy * 0.55, pa.z),
      new Vector3(pb.x, pb.y + dy * 0.55, pb.z),
      pb,
    )
  }
  const mid = pa.clone().add(pb).multiplyScalar(0.5)
  const dist = pa.distanceTo(pb)
  if (Math.abs(dy) < 0.5) {
    // Same stratum: lift the arc and pull it slightly towards the axis.
    mid.x *= 0.86
    mid.z *= 0.86
    mid.y += Math.min(2.1, 0.45 + 0.11 * dist)
  } else {
    // Between strata: bow outwards so it does not cut through the middle.
    mid.x *= 1.14
    mid.z *= 1.14
    mid.y += 0.5
  }
  return new QuadraticBezierCurve3(pa, mid, pb)
}

interface Props {
  link: Link
  a: Vec3
  b: Vec3
  /** 1 when no node is selected, >1 when attached to the selected node, <1 otherwise. */
  focus: number
  /** Colour at rest. */
  tone: string
}

function EdgeTube({ link, a, b, focus, tone }: Props) {
  const { geometry, length } = useMemo(() => {
    const curve = curveFor(a, b, link.hier)
    return {
      geometry: new TubeGeometry(curve, link.hier ? 28 : 44, link.hier ? 0.016 : 0.024, 5, false),
      length: curve.getLength(),
    }
  }, [a, b, link.hier])
  useEffect(() => () => geometry.dispose(), [geometry])

  const mat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: EDGE_VERT,
        fragmentShader: EDGE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uColor: { value: new Color(tone) },
          uAlpha: { value: 0 },
          uTime: { value: 0 },
          uDash: { value: 0 },
          uFlow: { value: 0 },
          uPulse: { value: -1 },
          uPulseGain: { value: 1 },
          uSwell: { value: 0 },
          uTrail: { value: 0 },
          uDir: { value: 1 },
          uComets: { value: 3 },
          uSpeed: { value: 0.4 },
          uPulseColor: { value: new Color(BONE) },
          uLit: { value: 0 },
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  useEffect(() => () => mat.dispose(), [mat])

  useFrame((_, dt) => {
    const st = useStore.getState()
    const u = mat.uniforms
    ;(u.uColor.value as Color).set(tone)
    const t = live.t
    const k = still ? 1 : 1 - Math.exp(-dt * 6)

    let pulse = -1
    let lit = 0
    let color: string | null = null
    const pulses = st.playback?.pulses.get(link.key)
    if (pulses) {
      for (const p of pulses) {
        if (t >= p.end) {
          lit = 1
          color = p.color
        } else if (t >= p.start) {
          const x = (t - p.start) / (p.end - p.start)
          const e = x * x * (3 - 2 * x)
          pulse = p.forward ? e : 1 - e
          color = p.color
        }
      }
    }
    // Once the change has played, the cascade keeps repeating, softer, in the
    // same order and direction, so the paths go on showing which way it ran.
    let gain = 1
    if (pulses && lit && !st.playing && !still && st.playback) {
      const tt = live.time % (st.playback.duration + 2.2)
      for (const p of pulses) {
        if (tt >= p.start && tt < p.end) {
          const x = (tt - p.start) / (p.end - p.start)
          const e = x * x * (3 - 2 * x)
          pulse = p.forward ? e : 1 - e
          color = p.color
          gain = 0.6
        }
      }
    }
    // With a causal path in focus, its connections thicken and show which way
    // the effect ran; every other connection all but disappears, including the
    // ones that carried other parts of the change.
    const tr = live.trail
    const on = tr?.links.get(link.key)
    let forward = true
    if (pulses) for (const p of pulses) forward = p.forward
    let litScale = Math.min(1, focus + 0.5)
    let alphaScale = focus
    let trail = lit && !still ? 0.7 : 0
    // Any connection that carried part of the change is drawn a little thicker.
    let swell = lit ? 0.012 : 0
    if (tr) {
      if (on) {
        forward = on.forward
        color = on.color
        litScale = 1
        alphaScale = 2
        trail = still ? 0 : on.rank === 'up' ? 1 : 0.7
        swell = on.rank === 'up' ? 0.034 : 0.02
      } else {
        litScale = tr.soft ? 0.3 : 0.05
        alphaScale = tr.soft ? 0.45 : 0.12
        trail = 0
        pulse = -1
      }
    }
    if (color) (u.uPulseColor.value as Color).set(color)
    u.uPulse.value = pulse
    u.uPulseGain.value = gain
    u.uLit.value += (lit * live.edgeFade * litScale - u.uLit.value) * k
    // While the pulse is crossing a connection the comets on it step back, so
    // the two never compete for the same line.
    if (pulse >= 0) trail *= 0.15
    u.uTrail.value += (trail * live.edgeFade - u.uTrail.value) * k
    u.uSwell.value += (swell - u.uSwell.value) * k
    u.uDir.value = forward ? 1 : -1
    // Long comets (about 7 units each) moving at one steady speed on every connection.
    const comets = Math.max(1, Math.round(length / 7))
    u.uComets.value = comets
    u.uSpeed.value = (2.4 * comets) / Math.max(1, length)

    // At rest the lines whisper; they speak up when hovered, selected or carrying an effect.
    // With a change on screen, lines that carry none of it all but disappear.
    const quiet = st.playback && !pulses ? 0.22 : 1
    const base = (link.hier ? 0.2 : link.edge?.proposed ? 0.8 : 0.07) * quiet
    u.uAlpha.value += (base * alphaScale * live.edgeFade - u.uAlpha.value) * k
    u.uTime.value = still ? 0 : live.time
    u.uDash.value = link.hier ? 0 : Math.max(3, Math.round(length * 1.5))
    u.uFlow.value = link.hier ? 0 : st.status === 'thinking' ? 1.8 : 0.32
  })

  return <mesh geometry={geometry} material={mat} />
}

export function Edges() {
  const links = useStore((s) => s.links)
  const layout = useStore((s) => s.layout)
  const selectedId = useStore((s) => s.selectedId)
  const hoveredId = useStore((s) => s.hoveredId)
  const nodes = useStore((s) => s.nodes)
  const focusId = selectedId ?? hoveredId
  const levelOf = useMemo(() => new Map(nodes.map((n) => [n.id, n.level])), [nodes])

  return (
    <>
      {links.map((l) => {
        const a = layout.pos.get(l.a)
        const b = layout.pos.get(l.b)
        if (!a || !b) return null
        const attached = focusId === l.a || focusId === l.b
        const focus = !focusId ? 1 : attached ? (l.hier ? 2.6 : 6) : selectedId ? 0.25 : 0.7
        // A reports-to line takes the hue of the lower stratum it reaches.
        const lower = Math.max(levelOf.get(l.a) ?? 0, levelOf.get(l.b) ?? 0)
        const tone = l.hier ? TINTS[lower % TINTS.length] : DEPENDENCY
        return <EdgeTube key={l.key} link={l} a={a} b={b} focus={focus} tone={tone} />
      })}
    </>
  )
}
