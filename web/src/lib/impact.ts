// Turns an impact record into what the screen needs: per-node states, the
// pulses that travel along connections, timing, and the magnitude score.

import type {
  Company,
  Effect,
  EffectState,
  ImpactRecord,
  Link,
  OrgEdge,
  OrgNode,
  View,
} from '../types'

// Playback timing, in seconds.
export const T_LEAD = 0.7 // quiet beat before the epicentre strikes
export const T_HOP = 1.15 // gap between one hop landing and the next
export const T_TRAVEL = 0.85 // how long a pulse spends on a connection
export const T_TAIL = 1.6 // settle time after the last hop

export const hitTime = (hop: number) => T_LEAD + hop * T_HOP

/** Mirrors the CSS custom properties in tokens.css. */
export const STATE_COLOR: Record<EffectState, string> = {
  'pos-long': '#2fe6a0',
  'pos-short': '#a5f3d3',
  'neg-short': '#ff9db0',
  'neg-long': '#ff3d5a',
  neutral: '#f7e8d4',
}
export const BONE = '#f7e8d4'
/** Brand heat, used for rings at rest and the marker around a chosen node. */
export const EMBER = '#ff7a3c'
export const GOLD = '#ffc24d'
/** Colour of a node no change has touched, by kind. */
export const REST: Record<string, string> = { executive: '#ffd98a', department: '#f6b48e', team: '#e0d2fb' }

export const STATE_LABEL: Record<EffectState, string> = {
  'pos-long': 'Long-term gain',
  'pos-short': 'Short-term gain',
  'neg-short': 'Short-term loss',
  'neg-long': 'Long-term loss',
  neutral: 'Balanced',
}

export function effectState(e: Pick<Effect, 'polarity' | 'horizon'>): EffectState {
  if (e.polarity === 'positive') return e.horizon === 'long' ? 'pos-long' : 'pos-short'
  return e.horizon === 'long' ? 'neg-long' : 'neg-short'
}

export interface NodeImpact {
  /** Up to three effects, earliest hop first, then strongest. */
  effects: Effect[]
  firstHit: number
  /** Signed totals: positive means a gain. */
  short: number
  long: number
  states: Record<View, EffectState>
  /** 0-1, how hard this node is hit overall. */
  strength: number
}

export interface Pulse {
  start: number
  end: number
  /** True when the pulse runs from link.a to link.b. */
  forward: boolean
  color: string
  strength: number
}

/** One step of the cascade: an effect passing from one unit to the next along a connection. */
export interface Step {
  from: string
  to: string
  hop: number
  /** Key of the connection it travels along. */
  key: string
  /** True when it runs from link.a to link.b. */
  forward: boolean
  color: string
}

/** The causal path through one unit: how the effect reached it and where it goes next. */
export interface Trail {
  links: Map<string, { forward: boolean; rank: 'up' | 'down'; color: string }>
  /** Every unit on the path, with how many steps it is from the start. */
  nodes: Map<string, number>
}

export interface Hit {
  t: number
  node: string
  color: string
  strength: number
  epicentre: boolean
}

export interface Playback {
  record: ImpactRecord
  nodes: Map<string, NodeImpact>
  pulses: Map<string, Pulse[]>
  steps: Step[]
  hits: Hit[]
  duration: number
  magnitude: number
  counts: Record<EffectState, number>
}

/** The org chart with a record's changes applied. */
export function applyChanges(
  company: Company,
  record: ImpactRecord | null,
): { nodes: OrgNode[]; edges: OrgEdge[] } {
  const ch = record?.graphChanges
  if (!ch) return { nodes: company.nodes, edges: company.edges }
  const removed = new Set(ch.removeNodes ?? [])
  const resized = new Map((ch.resize ?? []).map((r) => [r.id, r.headcount]))
  const nodes = company.nodes
    .filter((n) => !removed.has(n.id))
    .map((n) => (resized.has(n.id) ? { ...n, headcount: resized.get(n.id)! } : n))
    .concat((ch.addNodes ?? []).map((n) => ({ ...n, proposed: true })))
  const ids = new Set(nodes.map((n) => n.id))
  const edges = company.edges
    .concat((ch.addEdges ?? []).map((e) => ({ ...e, proposed: true })))
    .filter((e) => ids.has(e.source) && ids.has(e.target))
  return { nodes, edges }
}

/** Every drawable connection: reports-to links first, then dependencies. */
export function buildLinks(nodes: OrgNode[], edges: OrgEdge[]): Link[] {
  const ids = new Set(nodes.map((n) => n.id))
  const links: Link[] = []
  for (const n of nodes) {
    if (n.parent && ids.has(n.parent)) {
      links.push({ key: `h:${n.parent}>${n.id}`, a: n.parent, b: n.id, hier: true })
    }
  }
  for (const e of edges) {
    links.push({ key: `d:${e.id}`, a: e.source, b: e.target, hier: false, edge: e })
  }
  return links
}

const NET_FLOOR = 0.12

function stateFrom(short: number, long: number, view: View): EffectState {
  if (view === 'short') return Math.abs(short) < 0.05 ? 'neutral' : short > 0 ? 'pos-short' : 'neg-short'
  if (view === 'long') return Math.abs(long) < 0.05 ? 'neutral' : long > 0 ? 'pos-long' : 'neg-long'
  // Net: the lasting effect wins unless the short-term one clearly outweighs it.
  if (Math.abs(long) >= Math.abs(short) * 0.9 && Math.abs(long) > NET_FLOOR) {
    return long > 0 ? 'pos-long' : 'neg-long'
  }
  if (Math.abs(short) > NET_FLOOR) return short > 0 ? 'pos-short' : 'neg-short'
  return 'neutral'
}

export function buildPlayback(record: ImpactRecord, nodes: OrgNode[], links: Link[]): Playback {
  const known = new Set(nodes.map((n) => n.id))
  const byNode = new Map<string, Effect[]>()
  for (const e of record.effects) {
    if (!known.has(e.node)) continue
    const list = byNode.get(e.node) ?? []
    list.push(e)
    byNode.set(e.node, list)
  }

  const impacts = new Map<string, NodeImpact>()
  const counts: Record<EffectState, number> = {
    'pos-long': 0,
    'pos-short': 0,
    'neg-short': 0,
    'neg-long': 0,
    neutral: 0,
  }
  let maxHop = 0
  for (const [id, all] of byNode) {
    const effects = [...all]
      .sort((x, y) => y.strength - x.strength)
      .slice(0, 3)
      .sort((x, y) => x.hop - y.hop || y.strength - x.strength)
    let short = 0
    let long = 0
    for (const e of effects) {
      const signed = e.polarity === 'positive' ? e.strength : -e.strength
      if (e.horizon === 'short') short += signed
      else long += signed
      maxHop = Math.max(maxHop, e.hop)
    }
    const states = {
      net: stateFrom(short, long, 'net'),
      short: stateFrom(short, long, 'short'),
      long: stateFrom(short, long, 'long'),
    }
    counts[states.net] += 1
    impacts.set(id, {
      effects,
      firstHit: hitTime(effects[0].hop),
      short,
      long,
      states,
      strength: Math.min(1, Math.max(...effects.map((e) => e.strength))),
    })
  }

  // Pulses: one per connection per hop, coloured by the strongest effect it carries.
  const pulses = new Map<string, Pulse[]>()
  const steps: Step[] = []
  const hitMap = new Map<string, Hit>()
  for (const imp of impacts.values()) {
    for (const e of imp.effects) {
      const color = STATE_COLOR[effectState(e)]
      const hk = `${e.node}@${e.hop}`
      const prev = hitMap.get(hk)
      if (!prev || prev.strength < e.strength) {
        hitMap.set(hk, {
          t: hitTime(e.hop),
          node: e.node,
          color,
          strength: e.strength,
          epicentre: e.hop === 0,
        })
      }
      if (!e.via) continue
      const link =
        links.find((l) => !l.hier && ((l.a === e.via && l.b === e.node) || (l.b === e.via && l.a === e.node))) ??
        links.find((l) => l.hier && ((l.a === e.via && l.b === e.node) || (l.b === e.via && l.a === e.node)))
      if (!link) continue
      steps.push({ from: e.via, to: e.node, hop: e.hop, key: link.key, forward: link.a === e.via, color })
      const list = pulses.get(link.key) ?? []
      const end = hitTime(e.hop)
      const same = list.find((p) => p.end === end)
      if (same) {
        if (same.strength < e.strength) {
          same.color = color
          same.strength = e.strength
        }
      } else {
        list.push({ start: end - T_TRAVEL, end, forward: link.a === e.via, color, strength: e.strength })
      }
      pulses.set(link.key, list)
    }
  }

  return {
    record,
    nodes: impacts,
    pulses,
    steps,
    hits: [...hitMap.values()].sort((x, y) => x.t - y.t),
    duration: hitTime(maxHop) + T_TAIL,
    magnitude: magnitude(record, nodes.length),
    counts,
  }
}

/**
 * The causal path through one unit of a change: every step that led to it
 * ("up") and every step that follows from it ("down"). Null when the change
 * does not touch that unit.
 */
export function trailOf(pb: Playback, id: string): Trail | null {
  const imp = pb.nodes.get(id)
  if (!imp) return null
  const links: Trail['links'] = new Map()
  const nodes = new Map<string, number>([[id, Math.min(...imp.effects.map((e) => e.hop))]])
  const up = (node: string, hop: number) => {
    for (const s of pb.steps) {
      if (s.to !== node || s.hop !== hop) continue
      if (!links.has(s.key)) links.set(s.key, { forward: s.forward, rank: 'up', color: s.color })
      nodes.set(s.from, Math.min(nodes.get(s.from) ?? 99, hop - 1))
      up(s.from, hop - 1)
    }
  }
  const down = (node: string, hop: number) => {
    for (const s of pb.steps) {
      if (s.from !== node || s.hop !== hop + 1) continue
      if (!links.has(s.key)) links.set(s.key, { forward: s.forward, rank: 'down', color: s.color })
      if (!nodes.has(s.to)) nodes.set(s.to, s.hop)
      down(s.to, s.hop)
    }
  }
  for (const e of imp.effects) up(id, e.hop)
  for (const e of imp.effects) down(id, e.hop)
  return { links, nodes }
}

/**
 * One number for how disruptive a change is, on a 0-10 scale.
 * Losses weigh more than gains, lasting effects more than temporary ones,
 * and reach (share of the company touched) adds up to two points.
 */
export function magnitude(record: ImpactRecord, totalNodes: number): number {
  let load = 0
  const touched = new Set<string>()
  for (const e of record.effects) {
    touched.add(e.node)
    load += e.strength * (e.polarity === 'negative' ? 1 : 0.4) * (e.horizon === 'long' ? 1.25 : 1)
  }
  const reach = totalNodes ? touched.size / totalNodes : 0
  return Math.min(9.9, Math.round((1.9 * Math.log2(1 + load) + 2 * reach) * 10) / 10)
}

export function magnitudeWord(m: number): string {
  if (m < 4) return 'Minor'
  if (m < 5.5) return 'Moderate'
  if (m < 7) return 'Strong'
  if (m < 8.5) return 'Major'
  return 'Severe'
}

/** What a node shows at playback time t: 'idle' until its first effect lands. */
export function stateAt(imp: NodeImpact | undefined, t: number, view: View): EffectState | 'idle' {
  if (!imp || t < imp.firstHit) return 'idle'
  return imp.states[view]
}

export function formatDate(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso + 'T00:00:00')
  return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
}
