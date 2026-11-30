// Shapes shared by the whole app. They mirror data/FORMAT.md.

export type NodeKind = 'executive' | 'department' | 'team'
export type EdgeKind = 'delivers' | 'supports' | 'funds' | 'informs'

export interface OrgNode {
  id: string
  name: string
  short: string
  level: number
  kind: NodeKind
  parent: string | null
  headcount: number
  description: string
  /** Added by the active change, or still being placed by the user. */
  proposed?: boolean
}

export interface OrgEdge {
  id: string
  source: string
  target: string
  kind: EdgeKind
  label: string
  weight: number
  proposed?: boolean
}

export interface Level {
  id: number
  name: string
}

export interface Company {
  company: { name: string; tagline: string; headcount: number; note?: string }
  levels: Level[]
  nodes: OrgNode[]
  edges: OrgEdge[]
}

export type Horizon = 'short' | 'long'
export type Polarity = 'positive' | 'negative'

export interface Evidence {
  type: 'policy' | 'event'
  id: string
  quote?: string
}

export interface Effect {
  id: string
  node: string
  via: string | null
  hop: number
  horizon: Horizon
  polarity: Polarity
  strength: number
  title: string
  reason: string
  evidence?: Evidence[]
}

export interface GraphChanges {
  addNodes?: OrgNode[]
  addEdges?: OrgEdge[]
  removeNodes?: string[]
  resize?: { id: string; headcount: number }[]
}

export interface ImpactRecord {
  id: string
  kind: 'past' | 'prediction'
  title: string
  date?: string
  category: string
  summary: string
  epicentres: string[]
  graphChanges?: GraphChanges
  effects: Effect[]
}

export interface Policy {
  id: string
  title: string
  owner: string
  updated: string
  sections: { heading: string; text: string }[]
}

export interface Proposal {
  name: string
  short: string
  kind: NodeKind
  headcount: number
  description: string
  suggestedLevel: number
  suggestedParent: string
}

export interface Suggestion {
  prompt: string
  title: string
  addsNode: boolean
}

export interface Retrieved {
  type: 'policy' | 'event'
  id: string
  title: string
  section?: string
}

export interface Health {
  status: string
  provider: string
  model: string
  configured: boolean
  embeddings: boolean
}

export type SimResult =
  | { status: 'needs_placement'; proposal: Proposal }
  | {
      status: 'ok'
      record: ImpactRecord
      source: 'saved' | 'model'
      provider?: string
      model?: string
      /** The lighter model answered in place of the main one. */
      quick?: boolean
      retrieved?: Retrieved[]
    }

/** The five net-effect states a node can show. */
export type EffectState = 'pos-long' | 'pos-short' | 'neg-short' | 'neg-long' | 'neutral'

/** Which time horizon the graph is colouring by. */
export type View = 'net' | 'short' | 'long'

/** One drawable connection: a reports-to link or a dependency edge. */
export interface Link {
  key: string
  a: string
  b: string
  hier: boolean
  edge?: OrgEdge
}
