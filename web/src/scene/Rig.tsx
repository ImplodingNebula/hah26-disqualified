// Camera behaviour: drag to turn, right-drag (or Shift-drag, or the arrow
// keys) to move, wheel to zoom towards the pointer, a slow turn when left
// alone, and a glide that brings a selected node round to face the viewer.

import { CameraControls, CameraControlsImpl } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { Box3, MathUtils, Vector3 } from 'three'
import type { PerspectiveCamera } from 'three'
import { useStore } from '../store'
import { still } from './Conductor'
import { CAMERA_USED, viewBus } from './view'

const { ACTION } = CameraControlsImpl
const POLAR = 1.25
const CENTRE_Y = -2.2
const INSPECTOR_W = 420
const RAIL_OPEN = 312
const RAIL_CLOSED = 52
const TOP = 56
const BOTTOM = 166
/** The point the camera looks at can be moved, but not out of sight of the structure. */
const BOUNDS = new Box3(new Vector3(-20, -14, -20), new Vector3(20, 9, 20))
const at = new Vector3()

/**
 * After many turns the camera's angle holds every full turn it has made (say
 * 9 x 360 degrees). Moving the look-at point resets only the angle it is
 * heading for, so the glide would unwind all of those turns. This drops the
 * whole turns from both, leaving just the short way round.
 */
function unwind(c: CameraControlsImpl) {
  c.normalizeRotations()
}

export function Rig() {
  const controls = useRef<CameraControlsImpl>(null)
  const size = useThree((s) => s.size)
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const selectedId = useStore((s) => s.selectedId)
  const railOpen = useStore((s) => s.railOpen)
  // The right-hand panel exists only while there is something to show in it.
  const inspector = useStore((s) => (s.selectedId || s.record || s.placing ? INSPECTOR_W : 0))
  const discR = useStore((s) => s.layout.discR)
  const levelY = useStore((s) => s.layout.levelY)
  const state = useRef({ lastInput: -100, home: 50, placed: false, hadSelection: false, reset: 0, used: false })

  // Distance at which the whole structure fits the free area between the panels.
  const wide = size.width >= 1000
  const freeW = wide ? size.width - inspector - (railOpen ? RAIL_OPEN : RAIL_CLOSED) : size.width
  const freeH = size.height - TOP - BOTTOM
  const outer = discR.length ? discR[discR.length - 1] : 13
  const tan = Math.tan(MathUtils.degToRad(camera.fov) / 2)
  const fitW = ((outer * 2 + 3.5) / Math.max(200, freeW)) * (size.height / (2 * tan))
  const span = levelY.length ? levelY[0] - levelY[levelY.length - 1] : 13
  const fitH =
    ((outer * 2 * Math.cos(POLAR) + span * Math.sin(POLAR) + 4) / Math.max(200, freeH)) * (size.height / (2 * tan))
  const home = MathUtils.clamp(Math.max(fitW, fitH), 30, 110)
  state.current.home = home

  useEffect(() => {
    const c = controls.current
    if (!c) return
    const s = state.current
    if (!s.placed) {
      // First frame: start a little further out and settle in.
      c.setTarget(0, CENTRE_Y, 0, false)
      c.rotateTo(0.5, POLAR, false)
      c.dollyTo(still ? home : home * 1.25, false)
      c.setBoundary(BOUNDS)
      s.placed = true
    }
    if (!useStore.getState().selectedId) c.dollyTo(home, true)
  }, [home])

  useEffect(() => {
    const c = controls.current
    if (!c) return
    const s = state.current
    const p = selectedId ? useStore.getState().layout.pos.get(selectedId) : undefined
    if (p) {
      // Turn the structure so the node faces the viewer, by the shorter way round.
      const want = Math.atan2(p[0], p[2])
      const delta = MathUtils.euclideanModulo(want - c.azimuthAngle + Math.PI, Math.PI * 2) - Math.PI
      c.setTarget(p[0] * 0.22, CENTRE_Y + (p[1] - CENTRE_Y) * 0.25, p[2] * 0.22, true)
      c.rotateTo(c.azimuthAngle + (Math.hypot(p[0], p[2]) < 0.5 ? 0 : delta), 1.18, true)
      c.dollyTo(Math.max(26, s.home * 0.92), true)
      unwind(c)
      s.hadSelection = true
    } else if (s.hadSelection) {
      c.setTarget(0, CENTRE_Y, 0, true)
      c.rotateTo(c.azimuthAngle, POLAR, true)
      c.dollyTo(s.home, true)
      unwind(c)
      s.hadSelection = false
    }
  }, [selectedId])

  useEffect(() => {
    const c = controls.current
    if (!c) return
    const touch = () => {
      state.current.lastInput = performance.now() / 1000
      if (!state.current.used) {
        state.current.used = true
        window.dispatchEvent(new Event(CAMERA_USED))
      }
    }
    c.addEventListener('control', touch)

    // Holding Shift turns a left-drag into a move; the arrow keys move too.
    const typing = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
    }
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Shift') c.mouseButtons.left = ACTION.TRUCK
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return
      const step = c.distance * 0.05
      if (e.key === 'ArrowLeft') c.truck(-step, 0, true)
      else if (e.key === 'ArrowRight') c.truck(step, 0, true)
      else if (e.key === 'ArrowUp') c.truck(0, -step, true)
      else if (e.key === 'ArrowDown') c.truck(0, step, true)
      else if (e.key === '+' || e.key === '=') viewBus.zoom += 1
      else if (e.key === '-') viewBus.zoom -= 1
      else if (e.key === '0') viewBus.reset++
      else return
      touch()
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Shift') c.mouseButtons.left = ACTION.ROTATE
    }
    const blur = () => {
      c.mouseButtons.left = ACTION.ROTATE
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      c.removeEventListener('control', touch)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])

  useFrame((_, dt) => {
    const c = controls.current
    if (!c) return
    const st = useStore.getState()

    // Keep the structure centred in the free area rather than under a panel.
    const unitsPerPx = (2 * c.distance * tan) / size.height
    const shiftX = wide ? ((railOpen ? RAIL_OPEN : RAIL_CLOSED) - inspector) / 2 : 0
    const shiftY = (BOTTOM - TOP) / 2
    c.setFocalOffset(-shiftX * unitsPerPx, shiftY * unitsPerPx, 0, !still)

    // Requests from the on-screen view buttons.
    if (viewBus.zoom !== 0) {
      c.dolly(viewBus.zoom * c.distance * 0.22, true)
      viewBus.zoom = 0
    }
    if (viewBus.reset !== state.current.reset) {
      state.current.reset = viewBus.reset
      state.current.lastInput = -100
      if (st.selectedId) st.pickNode(null)
      c.setTarget(0, CENTRE_Y, 0, true)
      c.rotateTo(c.azimuthAngle, POLAR, true)
      c.dollyTo(state.current.home, true)
      unwind(c)
    }

    // Left alone, the structure turns slowly. Once the viewer has moved it
    // themselves it waits much longer, and it never turns a view that has been
    // moved off-centre out from under them.
    const idle = performance.now() / 1000 - state.current.lastInput > 14
    c.getTarget(at)
    const centred = Math.hypot(at.x, at.z) < 1.5
    if (!still && idle && centred && !st.selectedId && !st.placing && !st.hoveredId) {
      c.rotate(dt * (st.playing ? 0.012 : 0.03), 0, false)
    }
  })

  return (
    <CameraControls
      ref={controls}
      makeDefault
      minDistance={16}
      maxDistance={120}
      minPolarAngle={0.5}
      maxPolarAngle={1.45}
      smoothTime={still ? 0.001 : 0.55}
      draggingSmoothTime={0.12}
      dollySpeed={0.6}
      dollyToCursor
      truckSpeed={1.6}
      mouseButtons={{ left: ACTION.ROTATE, middle: ACTION.TRUCK, right: ACTION.TRUCK, wheel: ACTION.DOLLY }}
      touches={{ one: ACTION.TOUCH_ROTATE, two: ACTION.TOUCH_DOLLY_TRUCK, three: ACTION.TOUCH_TRUCK }}
    />
  )
}
