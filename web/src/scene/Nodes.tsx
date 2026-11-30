// One mesh group per team/department: a cut-gem body, a soft halo, a marker
// ring, and a stem down to its stratum. Colour and halftone follow the node's
// effect state at the current playback time.

import { useFrame, useThree } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  AdditiveBlending,
  BufferAttribute,
  Color,
  CylinderGeometry,
  IcosahedronGeometry,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
} from 'three'
import type { BufferGeometry, Group, Mesh } from 'three'
import { BONE, EMBER, GOLD, REST, STATE_COLOR, stateAt } from '../lib/impact'
import { nodeRadius } from '../lib/layout'
import { GHOST_ID, useStore } from '../store'
import type { OrgNode } from '../types'
import { still } from './Conductor'
import { BILLBOARD_VERT, HALO_FRAG, NODE_FRAG, NODE_VERT, RING_FRAG } from './glsl'
import { DROP } from './Ground'
import { live } from './live'

/** Tags each triangle's corners so the shader can find the facet edges. */
function faceted(g: BufferGeometry) {
  const flat = g.index ? g.toNonIndexed() : g
  const n = flat.attributes.position.count
  const bary = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) bary[i * 3 + (i % 3)] = 1
  flat.setAttribute('bary', new BufferAttribute(bary, 3))
  return flat
}

// Shape says what kind of unit it is. A team is a many-faceted orb, a
// department is a tall crystal with one orbit around it, and the executive
// office is a twenty-sided gem inside a two-ring gyroscope.
const BODY = {
  team: faceted(new IcosahedronGeometry(1, 1)),
  department: faceted(new OctahedronGeometry(1, 0).scale(0.94, 1.42, 0.94)),
  executive: faceted(new IcosahedronGeometry(1.14, 0)),
}
/** How strongly the facet edges catch the light, per kind. */
const EDGE = { team: 0.16, department: 0.7, executive: 0.75 }
const ORBIT = new TorusGeometry(1, 0.014, 6, 72)
const QUAD = new PlaneGeometry(1, 1)
const HIT = new SphereGeometry(1, 12, 8)
const FOOT = new RingGeometry(0.13, 0.18, 28).rotateX(-Math.PI / 2)
const STEM = new CylinderGeometry(0.011, 0.011, 1, 5)
const groundMat = new MeshBasicMaterial({ color: '#6f5e86' })
const hitMat = new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })

interface Props {
  node: OrgNode
  /** Another node is selected and this one is not connected to it. */
  dim: boolean
  /** While placing a new team: this node could be chosen as its parent. */
  eligible: boolean
  /** While placing: this is the currently chosen parent. */
  chosen: boolean
}

function NodeMesh({ node, dim, eligible, chosen }: Props) {
  const r = nodeRadius(node)
  const ghost = node.id === GHOST_ID
  const group = useRef<Group>(null)
  const body = useRef<Mesh>(null)
  const orbitA = useRef<Mesh>(null)
  const orbitB = useRef<Mesh>(null)
  const bill = useRef<Group>(null)
  const canvas = useThree((s) => s.gl.domElement)
  const halo = useRef<Mesh>(null)
  const ring = useRef<Mesh>(null)
  const anim = useRef({ born: -1, stipple: 0, phase: Math.random() * 6.28 })
  const rest = REST[node.kind]
  const color = useMemo(() => new Color(rest), [rest])
  const target = useMemo(() => new Color(rest), [rest])
  const glow = useMemo(() => new Color(EMBER), [])
  const glowTarget = useMemo(() => new Color(EMBER), [])

  const mats = useMemo(
    () => ({
      body: new ShaderMaterial({
        vertexShader: NODE_VERT,
        fragmentShader: NODE_FRAG,
        wireframe: ghost,
        uniforms: {
          uColor: { value: new Color(BONE) },
          uGain: { value: 1 },
          uStipple: { value: 0 },
          uPixel: { value: 3 },
          uEdge: { value: EDGE[node.kind] },
        },
      }),
      orbit: new MeshBasicMaterial({
        color: BONE,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
      halo: new ShaderMaterial({
        vertexShader: BILLBOARD_VERT,
        fragmentShader: HALO_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uColor: { value: new Color(EMBER) }, uAlpha: { value: 0.2 } },
      }),
      ring: new ShaderMaterial({
        vertexShader: BILLBOARD_VERT,
        fragmentShader: RING_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        uniforms: {
          uColor: { value: new Color(GOLD) },
          uAlpha: { value: 0 },
          uTime: { value: 0 },
          uDash: { value: 0 },
          uCross: { value: 0 },
        },
      }),
    }),
    [ghost, node.kind],
  )
  useEffect(
    () => () => {
      mats.body.dispose()
      mats.orbit.dispose()
      mats.halo.dispose()
      mats.ring.dispose()
    },
    [mats],
  )

  useFrame((state, dt) => {
    const p = live.pos.get(node.id)
    if (!p || !group.current || !body.current || !bill.current || !halo.current || !ring.current) return
    const a = anim.current
    if (a.born < 0) a.born = live.time
    group.current.position.copy(p)

    const st = useStore.getState()
    const imp = st.playback?.nodes.get(node.id)
    const fx = stateAt(imp, live.t, st.view)
    const selected = st.selectedId === node.id
    const hovered = st.hoveredId === node.id
    const k = still ? 1 : 1 - Math.exp(-dt * 7)

    target.set(fx === 'idle' ? (node.proposed || selected ? BONE : rest) : STATE_COLOR[fx])
    glowTarget.set(fx === 'idle' ? EMBER : STATE_COLOR[fx])
    // With a change on screen, units it does not touch step back.
    const away = !!st.playback && !imp && !selected && !hovered && !node.proposed
    // With a causal path in focus, everything off that path steps back instead.
    const tr = live.trail
    const off = (tr ? !tr.nodes.has(node.id) : dim) && !selected && !hovered
    if (off || away) {
      target.multiplyScalar(off ? (tr?.soft ? 0.55 : 0.3) : 0.3)
      glowTarget.multiplyScalar(off ? (tr?.soft ? 0.4 : 0.15) : 0.12)
    }
    color.lerp(target, k)
    glow.lerp(glowTarget, k)

    const since = imp ? live.t - imp.firstHit : -1
    const flash = since >= 0 && !still ? Math.exp(-since * 2.4) : 0
    const grow = still ? 1 : Math.min(1, (live.time - a.born) / 0.7)
    const appear = 1 - Math.pow(1 - grow, 3)
    const breathe = still ? 0 : 0.03 * Math.sin(live.time * 1.3 + a.phase)
    const punch = 0.45 * flash * (imp?.strength ?? 0)
    body.current.scale.setScalar(r * appear * (1 + breathe + punch + (hovered ? 0.08 : 0)))
    if (!still) body.current.rotation.y += dt * (node.kind === 'team' ? 0.12 : 0.22)

    // Orbits: one around a department, two crossed around the executive office.
    const orbitScale = r * appear * (node.kind === 'executive' ? 1.75 : 1.5)
    if (orbitA.current) {
      orbitA.current.scale.setScalar(orbitScale)
      // A tilted ring that slowly precesses about the vertical.
      orbitA.current.rotation.set(1.22, a.phase + (still ? 0 : live.time * 0.35), 0, 'YXZ')
      mats.orbit.color.copy(color)
      mats.orbit.opacity = (off || away ? 0.4 : 1) * (fx === 'idle' ? 0.42 : 0.75)
    }
    if (orbitB.current) {
      orbitB.current.scale.setScalar(orbitScale * 0.86)
      orbitB.current.rotation.set(0.5, a.phase - (still ? 0 : live.time * 0.5), 0, 'YXZ')
    }

    const shortTerm = fx === 'pos-short' || fx === 'neg-short'
    a.stipple += ((shortTerm ? 1 : 0) - a.stipple) * k
    const u = mats.body.uniforms
    ;(u.uColor.value as Color).copy(color)
    u.uGain.value = fx === 'idle' ? (selected || hovered ? 1.25 : 0.92) : 1.25 + 1.6 * flash
    u.uStipple.value = a.stipple
    u.uPixel.value = live.pixel

    bill.current.quaternion.copy(state.camera.quaternion)
    halo.current.scale.setScalar(r * 6.2 * appear * (1 + 0.9 * flash))
    const h = mats.halo.uniforms
    ;(h.uColor.value as Color).copy(glow)
    h.uAlpha.value = fx === 'idle' ? (selected || hovered ? 0.5 : 0.22) : 0.5 + 0.5 * flash

    // Marker ring: solid when selected or chosen, broken when it is only a
    // hint, and a target mark on the node the change on screen started at.
    const origin = !!imp && since >= 0 && imp.effects.some((e) => e.hop === 0)
    const cross = origin && !selected && !chosen
    const ringAlpha = selected || chosen
      ? 1
      : cross
        ? 0.85
        : hovered
          ? 0.7
          : eligible
            ? 0.3 + (still ? 0 : 0.18 * Math.sin(live.time * 3 + a.phase))
            : node.proposed
              ? 0.75
              : 0
    const q = mats.ring.uniforms
    q.uAlpha.value += (ringAlpha - q.uAlpha.value) * k
    q.uCross.value = cross ? 1 : 0
    q.uDash.value = selected || chosen || cross ? 0 : node.proposed ? 18 : 12
    q.uTime.value = still ? 0 : live.time
    ring.current.visible = q.uAlpha.value > 0.02
    ring.current.scale.setScalar(r * (cross ? 5.4 : node.kind === 'team' ? 3.5 : 4.4) * appear)
  })

  const { pickNode, hover } = useStore.getState()
  const over = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    hover(node.id)
    canvas.style.cursor = 'pointer'
  }
  const out = () => {
    hover(null)
    canvas.style.cursor = ''
  }
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    pickNode(node.id)
  }

  const stemLen = Math.max(0.05, DROP - r)
  return (
    <group ref={group}>
      <mesh ref={body} geometry={BODY[node.kind]} material={mats.body} />
      {node.kind !== 'team' && !ghost && <mesh ref={orbitA} geometry={ORBIT} material={mats.orbit} />}
      {node.kind === 'executive' && <mesh ref={orbitB} geometry={ORBIT} material={mats.orbit} />}
      <group ref={bill}>
        <mesh ref={halo} geometry={QUAD} material={mats.halo} />
        <mesh ref={ring} geometry={QUAD} material={mats.ring} renderOrder={10} />
      </group>
      <mesh geometry={STEM} material={groundMat} position={[0, -r - stemLen / 2, 0]} scale={[1, stemLen, 1]} />
      <mesh geometry={FOOT} material={groundMat} position={[0, -DROP + 0.02, 0]} />
      <mesh
        geometry={HIT}
        material={hitMat}
        scale={Math.max(r * 1.7, 0.6)}
        onPointerOver={over}
        onPointerOut={out}
        onClick={click}
      />
    </group>
  )
}

export function Nodes() {
  const nodes = useStore((s) => s.nodes)
  const links = useStore((s) => s.links)
  const selectedId = useStore((s) => s.selectedId)
  const placing = useStore((s) => s.placing)

  // The selected node and everything directly connected to it stay bright.
  const near = useMemo(() => {
    if (!selectedId) return null
    const set = new Set([selectedId])
    for (const l of links) {
      if (l.a === selectedId) set.add(l.b)
      if (l.b === selectedId) set.add(l.a)
    }
    return set
  }, [selectedId, links])

  return (
    <>
      {nodes.map((n) => (
        <NodeMesh
          key={n.id}
          node={n}
          dim={!!near && !near.has(n.id)}
          eligible={!!placing && n.id !== GHOST_ID && n.level < placing.level}
          chosen={!!placing && placing.parent === n.id}
        />
      ))}
    </>
  )
}
