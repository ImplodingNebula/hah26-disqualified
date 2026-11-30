// A column of light that climbs from the floor through the unit a change
// starts at, then fades. It replaces a whole-screen flash: the eye is led to
// the origin instead of being hit everywhere at once.

import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { AdditiveBlending, Color, DoubleSide, PlaneGeometry, ShaderMaterial } from 'three'
import type { Mesh } from 'three'
import { useStore } from '../store'
import { BEACON_FRAG, BILLBOARD_VERT } from './glsl'
import { floorY } from './Ground'
import { BEACON_LIFE, live } from './live'

const SLOTS = 4
/** A unit-high strip standing on its base. */
const STRIP = new PlaneGeometry(1, 1).translate(0, 0.5, 0)

export function Beacons() {
  const levelY = useStore((s) => s.layout.levelY)
  const base = floorY(levelY)
  const meshes = useRef<(Mesh | null)[]>([])
  const mats = useMemo(
    () =>
      Array.from(
        { length: SLOTS },
        () =>
          new ShaderMaterial({
            vertexShader: BILLBOARD_VERT,
            fragmentShader: BEACON_FRAG,
            transparent: true,
            depthWrite: false,
            side: DoubleSide,
            blending: AdditiveBlending,
            uniforms: { uColor: { value: new Color() }, uAge: { value: 0 } },
          }),
      ),
    [],
  )
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats])

  useFrame(({ camera }) => {
    while (live.beacons.length && live.time - live.beacons[0].born > BEACON_LIFE) live.beacons.shift()
    for (let i = 0; i < SLOTS; i++) {
      const mesh = meshes.current[i]
      if (!mesh) continue
      const b = live.beacons[live.beacons.length - 1 - i]
      mesh.visible = !!b
      if (!b) continue
      mesh.position.set(b.pos.x, base, b.pos.z)
      mesh.scale.set(3.2, b.pos.y - base + 15, 1)
      // Stands upright and turns to face the viewer.
      mesh.rotation.y = Math.atan2(camera.position.x - b.pos.x, camera.position.z - b.pos.z)
      const u = mats[i].uniforms
      ;(u.uColor.value as Color).copy(b.color)
      u.uAge.value = live.time - b.born
    }
  })

  return (
    <>
      {mats.map((m, i) => (
        <mesh
          key={i}
          ref={(el) => {
            meshes.current[i] = el
          }}
          geometry={STRIP}
          material={m}
          visible={false}
          renderOrder={5}
        />
      ))}
    </>
  )
}
