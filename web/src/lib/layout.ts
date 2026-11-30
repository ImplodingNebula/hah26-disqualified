// Places every node on its stratum. Each org level is a ring at its own
// height; a node sits in the angular sector of the node it answers to, so
// teams cluster beneath their department.

import type { OrgNode } from '../types'

export type Vec3 = [number, number, number]

export interface Layout {
  pos: Map<string, Vec3>
  /** Height of each level's disc. */
  levelY: number[]
  /** Radius of each level's disc. */
  discR: number[]
}

const LEVEL_GAP = 6.5
const RING_STEP = 5.5
const TOP_Y = 6.2

export const levelY = (level: number) => TOP_Y - level * LEVEL_GAP
export const ringR = (level: number) => level * RING_STEP

export function computeLayout(nodes: OrgNode[], levelCount: number): Layout {
  const ids = new Set(nodes.map((n) => n.id))
  const children = new Map<string, OrgNode[]>()
  const roots: OrgNode[] = []
  for (const n of nodes) {
    if (n.parent && ids.has(n.parent)) {
      const list = children.get(n.parent) ?? []
      list.push(n)
      children.set(n.parent, list)
    } else roots.push(n)
  }

  const weight = new Map<string, number>()
  const weigh = (n: OrgNode): number => {
    const kids = children.get(n.id) ?? []
    const w = kids.length ? kids.reduce((s, k) => s + weigh(k), 0) + 0.45 : 1
    weight.set(n.id, w)
    return w
  }
  roots.forEach(weigh)

  const angle = new Map<string, number>()
  const assign = (n: OrgNode, a0: number, a1: number) => {
    angle.set(n.id, (a0 + a1) / 2)
    const kids = children.get(n.id) ?? []
    if (!kids.length) return
    const total = kids.reduce((s, k) => s + weight.get(k.id)!, 0)
    let a = a0
    for (const k of kids) {
      const span = ((a1 - a0) * weight.get(k.id)!) / total
      assign(k, a, a + span)
      a += span
    }
  }
  const totalRoot = roots.reduce((s, r) => s + weight.get(r.id)!, 0) || 1
  // Start slightly off-axis so no connection runs straight at the camera.
  let a = -0.35
  for (const r of roots) {
    const span = (Math.PI * 2 * weight.get(r.id)!) / totalRoot
    assign(r, a, a + span)
    a += span
  }

  // Crowded rings alternate between two radii so labels do not collide.
  const perLevel = new Map<number, OrgNode[]>()
  for (const n of nodes) {
    const list = perLevel.get(n.level) ?? []
    list.push(n)
    perLevel.set(n.level, list)
  }
  const pos = new Map<string, Vec3>()
  for (const [level, list] of perLevel) {
    list.sort((x, y) => angle.get(x.id)! - angle.get(y.id)!)
    const base = ringR(level)
    const stagger = list.length > 12 ? 0.9 : 0
    list.forEach((n, i) => {
      const lone = level === 0 && list.length === 1
      const r = lone ? 0 : Math.max(base, 1.7) + (i % 2 ? stagger : -stagger)
      const th = angle.get(n.id)!
      pos.set(n.id, [r * Math.sin(th), levelY(level), r * Math.cos(th)])
    })
  }

  const levelsOut = Math.max(levelCount, ...nodes.map((n) => n.level + 1))
  return {
    pos,
    levelY: Array.from({ length: levelsOut }, (_, i) => levelY(i)),
    discR: Array.from({ length: levelsOut }, (_, i) => (i === 0 ? 2.7 : ringR(i) + 2.5)),
  }
}

/** Sphere radius for a node: a fixed ramp on headcount so size is comparable. */
export function nodeRadius(n: Pick<OrgNode, 'headcount' | 'kind'>): number {
  const r = 0.2 + 0.052 * Math.sqrt(Math.max(1, n.headcount))
  if (n.kind === 'executive') return 0.62
  if (n.kind === 'department') return Math.min(0.78, r * 1.05)
  return r
}
