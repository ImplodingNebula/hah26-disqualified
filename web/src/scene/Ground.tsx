// The non-node surfaces: the dark void behind everything, the contour-mapped
// floor far below the structure, and the tinted glass disc ("stratum") under
// each org level.

import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  DoubleSide,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import { useStore } from '../store'
import { BACKGROUND_FRAG, BACKGROUND_VERT, FLOOR_FRAG, FLOOR_VERT, STRATUM_FRAG, STRATUM_VERT } from './glsl'
import { live } from './live'

/** How far below its nodes each stratum disc sits. */
export const DROP = 0.95
/** How far below the lowest stratum the floor lies. */
const FLOOR_DROP = 4.6
const FLOOR_RINGS = 12

/** Height of the floor for a given set of strata. */
export function floorY(levelY: number[]) {
  return (levelY.length ? levelY[levelY.length - 1] : -7) - DROP - FLOOR_DROP
}
const FLOOR_R = 160

const QUAD = new PlaneGeometry(2, 2)
const DISC = new CircleGeometry(1, 128).rotateX(-Math.PI / 2)
/** Each stratum has its own hue: gold at the top, then coral, then orchid. */
export const TINTS = ['#ffc24d', '#ff8a5c', '#b06be0']
const still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
const tmp = new Vector3()
const dir = new Vector3()
const buf = new Vector2()

export function Background() {
  const gl = useThree((s) => s.gl)
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: BACKGROUND_VERT,
        fragmentShader: BACKGROUND_FRAG,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uRes: { value: new Vector2(1, 1) },
          uTime: { value: 0 },
          uFlash: { value: 0 },
          uFlashCol: { value: new Color('#ff7a3c') },
          uHorizon: { value: 0 },
          uInk: { value: new Color('#07060b') },
          uHaze: { value: new Color('#171029') },
        },
      }),
    [],
  )
  useEffect(() => () => mat.dispose(), [mat])

  useFrame(({ camera }) => {
    const u = mat.uniforms
    gl.getDrawingBufferSize(buf)
    u.uRes.value.copy(buf)
    u.uTime.value = live.time
    u.uFlash.value = live.flash
    ;(u.uFlashCol.value as Color).copy(live.flashColor)
    // Where a level line of sight meets the screen: the floor's horizon.
    camera.getWorldDirection(dir)
    dir.y = 0
    dir.normalize()
    tmp.copy(camera.position).addScaledVector(dir, 5000).project(camera)
    u.uHorizon.value = (tmp.y * 0.5 + 0.5) * buf.y
  })

  return <mesh geometry={QUAD} material={mat} frustumCulled={false} renderOrder={-1000} />
}

export function Floor() {
  const levelY = useStore((s) => s.layout.levelY)
  const y = floorY(levelY)
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: FLOOR_VERT,
        fragmentShader: FLOOR_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uFade: { value: 0 },
          uCool: { value: new Color('#6f63d6') },
          uWarm: { value: new Color('#ff9a5c') },
          uRings: { value: Array.from({ length: FLOOR_RINGS }, () => new Vector4(0, 0, -1, 0)) },
          uRingCol: { value: Array.from({ length: FLOOR_RINGS }, () => new Color()) },
        },
      }),
    [],
  )
  useEffect(() => () => mat.dispose(), [mat])

  useFrame((_, dt) => {
    const u = mat.uniforms
    u.uTime.value = still ? 0 : live.time
    u.uFade.value = Math.min(1, u.uFade.value + dt * 0.9)
    // Rings flagged "far" (the hits of a change as it first plays) show on the floor too.
    let slot = 0
    for (let i = live.rings.length - 1; i >= 0 && slot < FLOOR_RINGS; i--) {
      const ring = live.rings[i]
      if (!ring.far) continue
      ;(u.uRings.value[slot] as Vector4).set(ring.pos.x, ring.pos.z, live.time - ring.born, ring.strength)
      ;(u.uRingCol.value[slot] as Color).copy(ring.color)
      slot++
    }
    for (; slot < FLOOR_RINGS; slot++) (u.uRings.value[slot] as Vector4).z = -1
  })

  return (
    <mesh geometry={DISC} material={mat} position={[0, y, 0]} scale={[FLOOR_R, 1, FLOOR_R]} renderOrder={-900} />
  )
}

function Stratum({ level, y, radius }: { level: number; y: number; radius: number }) {
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: STRATUM_VERT,
        fragmentShader: STRATUM_FRAG,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        uniforms: {
          uRadius: { value: radius },
          uFade: { value: 0 },
          uTone: { value: new Color(TINTS[level % TINTS.length]) },
          uRings: { value: Array.from({ length: 8 }, () => new Vector4(0, 0, -1, 0)) },
          uRingCol: { value: Array.from({ length: 8 }, () => new Color()) },
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [level],
  )
  useEffect(() => () => mat.dispose(), [mat])

  useFrame((_, dt) => {
    const u = mat.uniforms
    u.uRadius.value = radius
    u.uFade.value = Math.min(1, u.uFade.value + dt * 1.4)
    let slot = 0
    for (let i = live.rings.length - 1; i >= 0 && slot < 8; i--) {
      const ring = live.rings[i]
      if (ring.level !== level) continue
      ;(u.uRings.value[slot] as Vector4).set(ring.pos.x, ring.pos.z, live.time - ring.born, ring.strength)
      ;(u.uRingCol.value[slot] as Color).copy(ring.color)
      slot++
    }
    for (; slot < 8; slot++) (u.uRings.value[slot] as Vector4).z = -1
  })

  return <mesh geometry={DISC} material={mat} position={[0, y - DROP, 0]} scale={[radius, 1, radius]} />
}

export function Strata() {
  const layout = useStore((s) => s.layout)
  return (
    <>
      {layout.levelY.map((y, i) => (
        <Stratum key={i} level={i} y={y} radius={layout.discR[i]} />
      ))}
    </>
  )
}
