// Loads data from the API when it is running, and from the files bundled at
// build time when it is not. Saved runs work in both cases.

import companyJson from '../../../data/company.json'
import type {
  Company,
  Health,
  ImpactRecord,
  Policy,
  Proposal,
  SimResult,
  Suggestion,
} from '../types'

interface SavedRun {
  prompt: string
  interpret: (Partial<Proposal> & { addsNode?: boolean; node?: Partial<Proposal> }) | null
  record: ImpactRecord
}

const eventFiles = import.meta.glob<ImpactRecord>('../../../data/events/*.json', {
  eager: true,
  import: 'default',
})
const runFiles = import.meta.glob<SavedRun>('../../../data/cache/*.json', {
  eager: true,
  import: 'default',
})
const policyFiles = import.meta.glob<string>('../../../data/policies/*.md', {
  eager: true,
  query: '?raw',
  import: 'default',
})

const bundledEvents = (): ImpactRecord[] =>
  Object.values(eventFiles).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))

const savedRuns = (): SavedRun[] => Object.values(runFiles).filter((r) => r && r.prompt && r.record)

function parsePolicy(raw: string): Policy | null {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/)
  if (!m) return null
  const meta: Record<string, string> = {}
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':')
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  const sections = m[2]
    .split(/\r?\n(?=## )/)
    .filter((s) => s.startsWith('## '))
    .map((s) => {
      const [head, ...rest] = s.split(/\r?\n/)
      return { heading: head.replace(/^## /, '').trim(), text: rest.join('\n').trim() }
    })
  return {
    id: meta.id ?? '',
    title: meta.title ?? meta.id ?? '',
    owner: meta.owner ?? '',
    updated: meta.updated ?? '',
    sections,
  }
}

const bundledPolicies = (): Policy[] =>
  Object.values(policyFiles)
    .map(parsePolicy)
    .filter((p): p is Policy => !!p && !!p.id)

const bundledSuggestions = (): Suggestion[] =>
  Object.entries(runFiles)
    .filter(([path]) => !/\/auto-[^/]*$/.test(path))
    .map(([, r]) => ({ prompt: r.prompt, title: r.record.title, addsNode: !!r.interpret?.addsNode }))

async function getJSON<T>(path: string, ms = 4000): Promise<T> {
  const res = await fetch(path, { signal: AbortSignal.timeout(ms) })
  if (!res.ok) throw new Error(`${path} returned ${res.status}`)
  return (await res.json()) as T
}

export interface Loaded {
  company: Company
  events: ImpactRecord[]
  policies: Policy[]
  suggestions: Suggestion[]
  /** null when the API is not reachable and the app is running on bundled files. */
  health: Health | null
}

export async function loadAll(): Promise<Loaded> {
  try {
    const health = await getJSON<Health>('/api/health', 1500)
    const [company, events, policies, suggestions] = await Promise.all([
      getJSON<Company>('/api/company'),
      getJSON<ImpactRecord[]>('/api/events'),
      getJSON<Policy[]>('/api/policies'),
      getJSON<Suggestion[]>('/api/suggestions'),
    ])
    return { company, events, policies, suggestions, health }
  } catch {
    return {
      company: companyJson as Company,
      events: bundledEvents(),
      policies: bundledPolicies(),
      suggestions: bundledSuggestions(),
      health: null,
    }
  }
}

const normalise = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export interface Placement {
  level: number
  parent: string
}

function simulateLocally(prompt: string, placement?: Placement): SimResult {
  const run = savedRuns().find((r) => normalise(r.prompt) === normalise(prompt))
  if (!run) {
    throw new Error(
      'The prediction service is not reachable, so only saved proposals can run. Pick one from the list below the box.',
    )
  }
  const it = run.interpret
  if (it?.addsNode && !placement) {
    const node = it.node ?? it
    return {
      status: 'needs_placement',
      proposal: {
        name: node.name ?? 'New team',
        short: node.short ?? 'NEW',
        kind: node.kind ?? 'team',
        headcount: node.headcount ?? 10,
        description: node.description ?? '',
        suggestedLevel: it.suggestedLevel ?? 2,
        suggestedParent: it.suggestedParent ?? '',
      },
    }
  }
  const record: ImpactRecord = structuredClone(run.record)
  if (placement && record.graphChanges?.addNodes?.length) {
    record.graphChanges.addNodes[0].level = placement.level
    record.graphChanges.addNodes[0].parent = placement.parent
  }
  return { status: 'ok', record, source: 'saved' }
}

/**
 * Ask for the impact of a proposal. Uses the API when it is up; falls back to
 * the bundled saved runs when it cannot be reached.
 */
export async function simulate(
  prompt: string,
  apiUp: boolean,
  placement?: Placement,
  proposal?: Proposal,
): Promise<SimResult> {
  if (!apiUp) return simulateLocally(prompt, placement)
  let res: Response
  try {
    res = await fetch('/api/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, placement, proposal }),
      signal: AbortSignal.timeout(200_000),
    })
  } catch {
    return simulateLocally(prompt, placement)
  }
  if (!res.ok) {
    let message = `The prediction failed (error ${res.status}). Try again, or pick a saved proposal.`
    try {
      const body = await res.json()
      if (body?.detail?.message) message = body.detail.message
    } catch {
      // keep the generic message
    }
    throw new Error(message)
  }
  return (await res.json()) as SimResult
}
