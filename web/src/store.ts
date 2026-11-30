// One store for the whole app. The 3D scene and the panels both read from it.

import { create } from 'zustand'
import { loadAll, simulate } from './lib/data'
import { applyChanges, buildLinks, buildPlayback } from './lib/impact'
import type { Playback } from './lib/impact'
import { computeLayout } from './lib/layout'
import type { Layout } from './lib/layout'
import type {
  Company,
  Health,
  ImpactRecord,
  Link,
  OrgEdge,
  OrgNode,
  Policy,
  Proposal,
  Retrieved,
  Suggestion,
  View,
} from './types'

/** Id of the not-yet-confirmed node while the user is placing a new team. */
export const GHOST_ID = '__proposed'

export interface Placing {
  prompt: string
  proposal: Proposal
  level: number
  parent: string
}

export type Source = 'past' | 'saved' | 'model'

interface Store {
  ready: boolean
  company: Company | null
  events: ImpactRecord[]
  policies: Policy[]
  suggestions: Suggestion[]
  /** null means the API is not reachable and only bundled data and saved runs work. */
  health: Health | null

  // The graph as currently drawn (company + the active change + any node being placed).
  nodes: OrgNode[]
  edges: OrgEdge[]
  links: Link[]
  layout: Layout

  // The active change.
  record: ImpactRecord | null
  source: Source | null
  /** The lighter model wrote this prediction because the main one was busy. */
  quick: boolean
  retrieved: Retrieved[]
  playback: Playback | null
  /** performance.now() when playback began; -1 = show the settled result at once; 0 = nothing. */
  playStart: number
  playing: boolean

  view: View
  selectedId: string | null
  hoveredId: string | null
  railOpen: boolean

  status: 'idle' | 'thinking' | 'error'
  message: string | null
  placing: Placing | null

  init: () => Promise<void>
  playEvent: (id: string) => void
  replay: () => void
  clearRecord: () => void
  setView: (v: View) => void
  /** A node was clicked: selects it, or picks it as the parent while placing. */
  pickNode: (id: string | null) => void
  hover: (id: string | null) => void
  /** Selects the next (1) or previous (-1) unit the active change reaches. */
  stepAffected: (dir: 1 | -1) => void
  toggleRail: () => void
  propose: (prompt: string) => Promise<void>
  setPlacingLevel: (level: number) => void
  confirmPlacement: () => Promise<void>
  cancelPlacement: () => void
  dismissMessage: () => void
}

const emptyLayout: Layout = { pos: new Map(), levelY: [], discR: [] }

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function derive(company: Company, record: ImpactRecord | null, placing: Placing | null) {
  const base = applyChanges(company, record)
  let nodes = base.nodes
  if (placing) {
    const p = placing.proposal
    nodes = nodes.concat({
      id: GHOST_ID,
      name: p.name,
      short: p.short,
      level: placing.level,
      kind: p.kind,
      parent: placing.parent,
      headcount: p.headcount,
      description: p.description,
      proposed: true,
    })
  }
  const links = buildLinks(nodes, base.edges)
  return { nodes, edges: base.edges, links, layout: computeLayout(nodes, company.levels.length) }
}

let settleTimer: ReturnType<typeof setTimeout> | undefined

/** The units a change reaches, in the order the cascade hits them (strongest first within a step). */
export function affectedOrder(playback: Playback | null, nodes: OrgNode[]): string[] {
  if (!playback) return []
  const known = new Set(nodes.map((n) => n.id))
  return [...playback.nodes.entries()]
    .filter(([id]) => known.has(id))
    .sort((a, b) => a[1].firstHit - b[1].firstHit || b[1].strength - a[1].strength || a[0].localeCompare(b[0]))
    .map(([id]) => id)
}

export const useStore = create<Store>((set, get) => {
  const show = (record: ImpactRecord, source: Source, retrieved: Retrieved[] = [], quick = false) => {
    const company = get().company
    if (!company) return
    const graph = derive(company, record, null)
    const playback = buildPlayback(record, graph.nodes, graph.links)
    const still = reducedMotion()
    clearTimeout(settleTimer)
    set({
      ...graph,
      record,
      source,
      quick,
      retrieved,
      playback,
      playStart: still ? -1 : performance.now(),
      playing: !still,
      view: 'net',
      selectedId: null,
      placing: null,
      status: 'idle',
      message: null,
    })
    if (!still) settleTimer = setTimeout(() => set({ playing: false }), playback.duration * 1000)
  }

  const fail = (err: unknown) =>
    set({
      status: 'error',
      message: err instanceof Error ? err.message : 'Something went wrong. Try again.',
    })

  return {
    ready: false,
    company: null,
    events: [],
    policies: [],
    suggestions: [],
    health: null,
    nodes: [],
    edges: [],
    links: [],
    layout: emptyLayout,
    record: null,
    source: null,
    quick: false,
    retrieved: [],
    playback: null,
    playStart: 0,
    playing: false,
    view: 'net',
    selectedId: null,
    hoveredId: null,
    railOpen: true,
    status: 'idle',
    message: null,
    placing: null,

    init: async () => {
      const data = await loadAll()
      set({ ...data, ...derive(data.company, null, null), ready: true })
    },

    playEvent: (id) => {
      const rec = get().events.find((e) => e.id === id)
      if (rec) show(rec, 'past')
    },

    replay: () => {
      const { record, source, retrieved } = get()
      if (record && source) show(record, source, retrieved, get().quick)
    },

    clearRecord: () => {
      const company = get().company
      if (!company) return
      clearTimeout(settleTimer)
      set({
        ...derive(company, null, null),
        record: null,
        source: null,
        quick: false,
        retrieved: [],
        playback: null,
        playStart: 0,
        playing: false,
        selectedId: null,
        placing: null,
        status: 'idle',
        message: null,
      })
    },

    setView: (view) => set({ view }),

    pickNode: (id) => {
      const { placing, nodes, status } = get()
      if (placing) {
        if (status === 'thinking' || !id || id === GHOST_ID) return
        const target = nodes.find((n) => n.id === id)
        if (!target || target.level >= placing.level) return
        const next = { ...placing, parent: id }
        set({ placing: next, ...derive(get().company!, null, next) })
        return
      }
      set({ selectedId: id })
    },

    hover: (hoveredId) => set({ hoveredId }),

    stepAffected: (dir) => {
      const { playback, nodes, selectedId, placing } = get()
      if (placing) return
      const order = affectedOrder(playback, nodes)
      if (!order.length) return
      const i = selectedId ? order.indexOf(selectedId) : -1
      const next = i < 0 ? (dir > 0 ? 0 : order.length - 1) : (i + dir + order.length) % order.length
      set({ selectedId: order[next] })
    },
    toggleRail: () => set((s) => ({ railOpen: !s.railOpen })),

    propose: async (prompt) => {
      const text = prompt.trim()
      if (!text || get().status === 'thinking') return
      set({ status: 'thinking', message: null })
      try {
        const res = await simulate(text, !!get().health)
        if (res.status === 'ok') return show(res.record, res.source, res.retrieved, res.quick)
        // The proposal adds a team: let the user place it before predicting.
        const company = get().company!
        const p = res.proposal
        const level = Math.min(Math.max(1, p.suggestedLevel), company.levels.length - 1)
        const fits = company.nodes.find((n) => n.id === p.suggestedParent && n.level < level)
        const parent = fits?.id ?? company.nodes.find((n) => n.level === level - 1)!.id
        const placing: Placing = { prompt: text, proposal: p, level, parent }
        clearTimeout(settleTimer)
        set({
          ...derive(company, null, placing),
          record: null,
          source: null,
          quick: false,
          retrieved: [],
          playback: null,
          playStart: 0,
          playing: false,
          selectedId: null,
          placing,
          status: 'idle',
        })
      } catch (err) {
        fail(err)
      }
    },

    setPlacingLevel: (level) => {
      const { placing, company, status } = get()
      if (!placing || !company || status === 'thinking') return
      const current = company.nodes.find((n) => n.id === placing.parent)
      const parent =
        current && current.level < level ? current.id : company.nodes.find((n) => n.level === level - 1)!.id
      const next = { ...placing, level, parent }
      set({ placing: next, ...derive(company, null, next) })
    },

    confirmPlacement: async () => {
      const { placing, status, health } = get()
      if (!placing || status === 'thinking') return
      set({ status: 'thinking', message: null })
      try {
        const res = await simulate(
          placing.prompt,
          !!health,
          { level: placing.level, parent: placing.parent },
          placing.proposal,
        )
        if (res.status === 'ok') show(res.record, res.source, res.retrieved, res.quick)
        else throw new Error('The prediction did not return a result. Try again.')
      } catch (err) {
        fail(err)
      }
    },

    cancelPlacement: () => {
      const company = get().company
      if (company) set({ ...derive(company, null, null), placing: null, status: 'idle', message: null })
    },

    dismissMessage: () => set({ message: null, status: get().status === 'error' ? 'idle' : get().status }),
  }
})

/**
 * Seconds since the active change started playing. Returns a large number when
 * the result should be shown settled, and -1 when nothing is active.
 */
export function playbackTime(): number {
  const { playStart, playback } = useStore.getState()
  if (!playback || playStart === 0) return -1
  if (playStart < 0) return 1e6
  return (performance.now() - playStart) / 1000
}
