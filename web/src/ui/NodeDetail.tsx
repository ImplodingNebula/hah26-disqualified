import { useEffect } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { STATE_LABEL, effectState } from '../lib/impact'
import type { Playback } from '../lib/impact'
import { affectedOrder, useStore } from '../store'
import type { Effect, Evidence } from '../types'
import { Emph } from './Emph'
import { ChevronLeft, ChevronRight, EffectArrow, RelDown, RelIn, RelOut, RelUp, Swatch } from './icons'
import { capitalise, strengthWord } from './text'

function EvidenceItem({ ev }: { ev: Evidence }) {
  const policy = useStore((s) => (ev.type === 'policy' ? s.policies.find((p) => p.id === ev.id) : undefined))
  const event = useStore((s) => (ev.type === 'event' ? s.events.find((e) => e.id === ev.id) : undefined))
  const playEvent = useStore((s) => s.playEvent)

  if (ev.type === 'policy') {
    return (
      <li data-kind="policy">
        <span className="pill" data-kind="policy">
          Policy
        </span>
        <cite>{policy?.title ?? ev.id}</cite>
        {ev.quote ? <q>{ev.quote}</q> : null}
      </li>
    )
  }
  return (
    <li data-kind="event">
      <span className="pill" data-kind="event">
        Precedent
      </span>
      {event ? (
        <button type="button" className="link" onClick={() => playEvent(event.id)} title="Replay this past change">
          {event.title}
        </button>
      ) : (
        <cite>{ev.id}</cite>
      )}
      {ev.quote ? <span className="ev-note">{ev.quote}</span> : null}
    </li>
  )
}

/** The policy passages and past changes behind an effect, folded to one line until asked for. */
function Why({ evidence }: { evidence: Evidence[] }) {
  const first = evidence[0]
  const title = useStore((s) =>
    first.type === 'policy'
      ? s.policies.find((p) => p.id === first.id)?.title
      : s.events.find((e) => e.id === first.id)?.title,
  )
  return (
    <details className="fold">
      <summary>
        <ChevronRight />
        <span className="fold-label">Why</span>
        <span className="fold-src">{title ?? first.id}</span>
        {evidence.length > 1 ? <span className="fold-more">+{evidence.length - 1} more</span> : null}
      </summary>
      <ul className="evidence">
        {evidence.map((ev, i) => (
          <EvidenceItem key={`${ev.id}-${i}`} ev={ev} />
        ))}
      </ul>
    </details>
  )
}

function EffectBlock({ fx, index }: { fx: Effect; index: number }) {
  const viaName = useStore((s) => (fx.via ? s.nodes.find((n) => n.id === fx.via)?.name : undefined))
  const pickNode = useStore((s) => s.pickNode)
  const state = effectState(fx)
  const gain = fx.polarity === 'positive'
  const pct = Math.round(Math.min(1, Math.max(0, fx.strength)) * 100)

  return (
    <li className="fx" data-state={state} style={{ '--i': index } as CSSProperties}>
      <EffectArrow polarity={fx.polarity} horizon={fx.horizon} state={state} />
      <div className="fx-main">
        <h4 className="fx-title">
          <Emph text={fx.title} />
        </h4>
        <p className="fx-meta">
          <span className="fx-kind">{gain ? 'Gain' : 'Loss'}</span>
          <span>{fx.horizon === 'long' ? 'about 2 years' : 'about 3 months'}</span>
          <span className="fx-strength">
            <span
              className="meter"
              role="meter"
              aria-label="Strength"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              aria-valuetext={strengthWord(fx.strength)}
            >
              <span style={{ width: `${pct}%` }} />
            </span>
            {strengthWord(fx.strength)}
          </span>
        </p>
        <p className="fx-reason">
          <Emph text={fx.reason} />
        </p>
        {fx.via && viaName ? (
          <p className="fx-via">
            Passed on by{' '}
            <button type="button" className="link" onClick={() => pickNode(fx.via)}>
              {viaName}
            </button>
          </p>
        ) : null}
        {fx.evidence && fx.evidence.length > 0 ? <Why evidence={fx.evidence} /> : null}
      </div>
    </li>
  )
}

/** The chain of units an effect travelled through to reach `id`, origin first. */
function trailFor(playback: Playback, id: string): string[] {
  const path = [id]
  const seen = new Set(path)
  let fx = playback.nodes.get(id)?.effects[0]
  while (fx && fx.via && !seen.has(fx.via)) {
    path.unshift(fx.via)
    seen.add(fx.via)
    const hop = fx.hop
    fx = playback.nodes
      .get(fx.via)
      ?.effects.filter((e) => e.hop < hop)
      .sort((a, b) => b.hop - a.hop)[0]
  }
  return path
}

/** How the change on screen reached this unit: origin first, this unit last. */
function Trail({ id }: { id: string }) {
  const playback = useStore((s) => s.playback)
  const nodes = useStore((s) => s.nodes)
  const pickNode = useStore((s) => s.pickNode)
  if (!playback?.nodes.has(id)) return null
  const path = trailFor(playback, id)
  const name = (nid: string) => nodes.find((n) => n.id === nid)?.name ?? nid

  return (
    <nav className="trail" aria-label="How the change reached this unit">
      <span className="origin-mark" aria-hidden="true" />
      {path.length === 1 ? (
        <span className="trail-here">The change starts here</span>
      ) : (
        <ol>
          {path.map((nid, i) => (
            <li key={nid}>
              {i > 0 ? <ChevronRight /> : null}
              {i === path.length - 1 ? (
                <span className="trail-here" aria-current="step">
                  {name(nid)}
                </span>
              ) : (
                <button type="button" className="link" onClick={() => pickNode(nid)}>
                  {name(nid)}
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </nav>
  )
}

/** Walks the affected units in the order the cascade reaches them. */
function Stepper({ id }: { id: string }) {
  const playback = useStore((s) => s.playback)
  const nodes = useStore((s) => s.nodes)
  const stepAffected = useStore((s) => s.stepAffected)
  const order = affectedOrder(playback, nodes)
  if (order.length === 0) return null
  const at = order.indexOf(id)

  return (
    <div className="stepper" role="group" aria-label="Units this change reaches">
      <button
        type="button"
        className="icon-btn"
        onClick={() => stepAffected(-1)}
        aria-label="Previous affected unit"
        title="Previous affected unit"
      >
        <ChevronLeft />
      </button>
      <span className="stepper-count" aria-live="polite">
        {at >= 0 ? (
          <>
            <b>{at + 1}</b> of {order.length} affected
          </>
        ) : (
          <>Not affected</>
        )}
      </span>
      <button
        type="button"
        className="icon-btn"
        onClick={() => stepAffected(1)}
        aria-label="Next affected unit"
        title="Next affected unit"
      >
        <ChevronRight />
      </button>
    </div>
  )
}

interface Rel {
  key: string
  id: string
  /** Words before the unit's name. */
  lead?: string
  /** Words after the unit's name. */
  tail?: string
  proposed?: boolean
}

/**
 * One related unit. Pointing at it (or tabbing to it) lights it in the graph;
 * choosing it opens it. With a change on screen it also shows that unit's state.
 */
function RelRow({ rel }: { rel: Rel }) {
  const name = useStore((s) => s.nodes.find((n) => n.id === rel.id)?.name ?? rel.id)
  const active = useStore((s) => !!s.playback)
  const state = useStore((s) => s.playback?.nodes.get(rel.id)?.states[s.view])
  const pickNode = useStore((s) => s.pickNode)
  const hover = useStore((s) => s.hover)

  return (
    <li>
      <button
        type="button"
        className="rel-row"
        onClick={() => pickNode(rel.id)}
        onMouseEnter={() => hover(rel.id)}
        onMouseLeave={() => hover(null)}
        onFocus={() => hover(rel.id)}
        onBlur={() => hover(null)}
      >
        {active ? state ? <Swatch state={state} /> : <span className="rel-none" aria-hidden="true" /> : null}
        <span className="rel-text">
          {rel.lead ? <span className="rel-phrase">{rel.lead} </span> : null}
          <span className="rel-name">{name}</span>
          {rel.tail ? <span className="rel-phrase"> {rel.tail}</span> : null}
          {rel.proposed ? (
            <span className="pill pill-inline" data-kind="proposed">
              Proposed
            </span>
          ) : null}
          {active ? (
            <span className="sr-only">, {state ? STATE_LABEL[state] : 'not affected'} in this change</span>
          ) : null}
        </span>
      </button>
    </li>
  )
}

function RelGroup({ label, icon, rows }: { label: string; icon: ReactNode; rows: Rel[] }) {
  if (rows.length === 0) return null
  return (
    <div className="rel-group">
      <h4 className="rel-label">
        {icon}
        {label}
      </h4>
      <ul className="rel-rows">
        {rows.map((r) => (
          <RelRow key={r.key} rel={r} />
        ))}
      </ul>
    </div>
  )
}

export function NodeDetail({ id }: { id: string }) {
  const node = useStore((s) => s.nodes.find((n) => n.id === id))
  const nodes = useStore((s) => s.nodes)
  const edges = useStore((s) => s.edges)
  const levels = useStore((s) => s.company?.levels)
  const record = useStore((s) => s.record)
  const impact = useStore((s) => s.playback?.nodes.get(id))
  const view = useStore((s) => s.view)
  const pickNode = useStore((s) => s.pickNode)
  const hover = useStore((s) => s.hover)

  // A relationship row may still be lit in the graph when this panel changes.
  useEffect(() => () => hover(null), [hover])

  if (!node) {
    return (
      <div className="insp-body">
        <button type="button" className="back" onClick={() => pickNode(null)}>
          <ChevronLeft />
          Back
        </button>
        <p className="insp-lede">That team is not part of the graph any more.</p>
      </div>
    )
  }

  const levelName = levels?.find((l) => l.id === node.level)?.name ?? `Level ${node.level}`
  const children = nodes.filter((n) => n.parent === node.id)
  const up: Rel[] = node.parent ? [{ key: 'parent', id: node.parent }] : []
  // An arrow into this unit is something it needs; an arrow out is something it provides.
  const needs: Rel[] = edges
    .filter((e) => e.target === node.id)
    .map((e) => ({ key: e.id, id: e.source, tail: `${e.label} it`, proposed: e.proposed }))
  const gives: Rel[] = edges
    .filter((e) => e.source === node.id)
    .map((e) => ({ key: e.id, id: e.target, lead: capitalise(e.label), proposed: e.proposed }))
  const down: Rel[] = children.map((c) => ({ key: c.id, id: c.id, tail: `${c.headcount} people` }))
  const downLabel = children.every((c) => c.kind === 'team') ? 'Its teams' : 'Reports into it'

  return (
    <div className="insp-body">
      <div className="insp-nav">
        <button type="button" className="back" onClick={() => pickNode(null)} title="Back (Esc)">
          <ChevronLeft />
          {record ? 'Change summary' : 'Close'}
        </button>
        {record ? <Stepper id={id} /> : null}
      </div>
      {record ? <Trail id={id} /> : null}

      <h2 className="insp-title">{node.name}</h2>
      <p className="insp-meta">
        <span className="pill" data-level={Math.min(node.level, 2)}>
          {levelName}
        </span>
        {node.proposed ? (
          <span className="pill" data-kind="proposed">
            Proposed
          </span>
        ) : null}
        <span className="meta-fact">
          <span className="figure">{node.headcount}</span> people
        </span>
      </p>
      <p className="insp-lede">{node.description}</p>

      {record ? (
        <section>
          <div className="section-head">
            <h3 className="section-title">In this change</h3>
            {impact ? (
              <p className="net-state" data-state={impact.states[view]}>
                <Swatch state={impact.states[view]} />
                {STATE_LABEL[impact.states[view]]}
                <span className="net-view">
                  {view === 'net' ? 'net' : view === 'short' ? 'at 3 months' : 'at 2 years'}
                </span>
              </p>
            ) : null}
          </div>
          {impact ? (
            <ul className="fx-list">
              {impact.effects.map((fx, i) => (
                <EffectBlock key={fx.id} fx={fx} index={i} />
              ))}
            </ul>
          ) : (
            <p className="quiet-note">
              "{record.title}" does not reach {node.name}. No effect on it is recorded or predicted.
            </p>
          )}
        </section>
      ) : null}

      <section>
        <h3 className="section-title">Relationships</h3>
        <div className="rel">
          <RelGroup label="Reports to" icon={<RelUp />} rows={up} />
          <RelGroup label="Depends on" icon={<RelIn />} rows={needs} />
          <RelGroup label="Supports" icon={<RelOut />} rows={gives} />
          <RelGroup label={downLabel} icon={<RelDown />} rows={down} />
        </div>
        {up.length + needs.length + gives.length + down.length === 0 ? (
          <p className="quiet-note">No relationships are recorded for this unit.</p>
        ) : null}
      </section>
    </div>
  )
}
