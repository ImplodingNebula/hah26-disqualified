import { MotionConfig, motion } from 'motion/react'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { STATE_LABEL, formatDate, magnitudeWord } from '../lib/impact'
import type { NodeImpact } from '../lib/impact'
import { useStore } from '../store'
import type { EffectState, View } from '../types'
import { Emph } from './Emph'
import { ArrowRight, ChevronRight, Close, Swatch } from './icons'
import { categoryLabel, providerName, useCountUp } from './text'

const ORDER: EffectState[] = ['neg-long', 'neg-short', 'neutral', 'pos-short', 'pos-long']

const VIEW_NAME: Record<View, string> = {
  net: 'net effect',
  short: 'effect in about 3 months',
  long: 'effect in about 2 years',
}

function score(imp: NodeImpact, view: View): number {
  if (view === 'short') return Math.abs(imp.short)
  if (view === 'long') return Math.abs(imp.long)
  return Math.abs(imp.short) + Math.abs(imp.long)
}

/** The effect that best explains a node's state in the current view. */
function leadEffect(imp: NodeImpact, view: View) {
  const pool = view === 'net' ? imp.effects : imp.effects.filter((e) => e.horizon === view)
  return [...pool].sort((a, b) => b.strength - a.strength)[0]
}

/** Ten cells that fill in sequence, one per magnitude point. */
function MagnitudeScale({ value }: { value: number }) {
  return (
    <div className="mag-scale" aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => {
        const fill = Math.min(1, Math.max(0, value - i))
        return (
          <span key={i} className="mag-cell" style={{ '--i': i } as CSSProperties}>
            <span style={{ width: `${fill * 100}%` }} />
          </span>
        )
      })}
    </div>
  )
}

export function ChangeSummary() {
  const record = useStore((s) => s.record)
  const playback = useStore((s) => s.playback)
  const source = useStore((s) => s.source)
  const quick = useStore((s) => s.quick)
  const retrieved = useStore((s) => s.retrieved)
  const view = useStore((s) => s.view)
  const nodes = useStore((s) => s.nodes)
  const health = useStore((s) => s.health)
  const pickNode = useStore((s) => s.pickNode)
  const clearRecord = useStore((s) => s.clearRecord)
  const counted = useCountUp(playback?.magnitude ?? 0, record?.id ?? '')
  const [full, setFull] = useState(false)

  if (!record || !playback) return null

  const origin =
    source === 'past'
      ? `Past change, ${formatDate(record.date)}`
      : source === 'model'
        ? `Predicted by ${providerName(health?.provider)}`
        : 'Prediction from a saved run'

  const names = new Map(nodes.map((n) => [n.id, n.name]))
  const rows = [...playback.nodes.entries()]
    .filter(([id]) => names.has(id))
    .map(([id, imp]) => ({ id, imp, score: score(imp, view) }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))

  // Losses first, then gains, then units the change touches without tipping either way.
  const groups = [
    { key: 'loss', label: 'Losses', tone: 'neg-short', rows: rows.filter((r) => r.imp.states[view].startsWith('neg')) },
    { key: 'gain', label: 'Gains', tone: 'pos-long', rows: rows.filter((r) => r.imp.states[view].startsWith('pos')) },
    { key: 'even', label: 'Balanced', tone: 'neutral', rows: rows.filter((r) => r.imp.states[view] === 'neutral') },
  ].filter((g) => g.rows.length > 0)
  const long = record.summary.length > 170

  const m = playback.magnitude
  const touched = playback.nodes.size
  const shown = ORDER.filter((s) => playback.counts[s] > 0)
  const estimate = source !== 'past'
  // Where the change lands first: the nodes it strikes directly.
  const starts = record.epicentres.filter((id) => names.has(id))

  return (
    <div className="insp-body">
      <div className="insp-head">
        <h2 className="insp-title">{record.title}</h2>
        <button type="button" className="icon-btn" onClick={clearRecord} aria-label="Clear this change" title="Clear this change">
          <Close />
        </button>
      </div>
      <p className="insp-meta">
        <span className="cat" data-cat={record.category}>
          {categoryLabel(record.category)}
        </span>
        {estimate ? (
          <span className="pill" data-kind="proposed">
            Estimate
          </span>
        ) : null}
        {origin}
        {quick ? (
          <span
            className="quick-hint"
            title="The main model was busy, so the quicker model answered. It tends to list fewer knock-on effects."
          >
            quick model
          </span>
        ) : null}
      </p>
      {estimate ? (
        <p className="insp-caveat">Reasoned from the recorded past changes and policies. Not a validated forecast.</p>
      ) : null}

      <section className="verdict" aria-label={`Magnitude ${m.toFixed(1)} out of 10, ${magnitudeWord(m)}`}>
        <div className="mag-line">
          <span className="mag-num" aria-hidden="true">
            {counted.toFixed(1)}
          </span>
          <div className="mag-side">
            <p className="mag-word">
              {magnitudeWord(m)}
              <span className="mag-unit">magnitude, out of 10</span>
            </p>
            <MagnitudeScale value={m} />
          </div>
        </div>
        <p className="reach-line">
          <span className="figure">{touched}</span> of {nodes.length} units touched
        </p>
        <div className="spread-bar" aria-hidden="true">
          {shown.map((s) => (
            <span key={s} className="spread-seg" data-state={s} style={{ flexGrow: playback.counts[s] }} />
          ))}
        </div>
        <ul className="spread-key">
          {shown.map((s) => (
            <li key={s}>
              <Swatch state={s} />
              <span className="figure">{playback.counts[s]}</span> {STATE_LABEL[s].toLowerCase()}
            </li>
          ))}
        </ul>
        <details className="fold fold-quiet">
          <summary>
            <ChevronRight />
            How is this scored?
          </summary>
          <p className="mag-note">
            Losses weigh more than gains, lasting effects more than passing ones, and wide reach adds up to two points.
          </p>
        </details>
      </section>

      <p className="insp-lede" data-clamp={long && !full}>
        <Emph text={record.summary} />
      </p>
      {long ? (
        <button type="button" className="more" onClick={() => setFull((v) => !v)} aria-expanded={full}>
          {full ? 'Less' : 'More'}
        </button>
      ) : null}
      {starts.length > 0 ? (
        <p className="insp-origin">
          <span className="origin-mark" aria-hidden="true" />
          <span>
            Starts at{' '}
            {starts.map((id, i) => (
              <span key={id}>
                {i > 0 ? (i === starts.length - 1 ? ' and ' : ', ') : ''}
                <button type="button" className="link" onClick={() => pickNode(id)}>
                  {names.get(id)}
                </button>
              </span>
            ))}
          </span>
        </p>
      ) : null}

      <section>
        <div className="section-head">
          <h3 className="section-title">Hardest hit</h3>
          <span className="section-aside">by {VIEW_NAME[view]}</span>
        </div>
        <MotionConfig reducedMotion="user">
          {groups.map((g) => (
            <div key={g.key} className="rank-group">
              <h4 className="rank-label" data-state={g.tone}>
                {g.label} <span className="rank-count">{g.rows.length}</span>
              </h4>
              <ol className="rank">
                {g.rows.map(({ id, imp, score: sc }, i) => {
                  const state = imp.states[view]
                  const lead = leadEffect(imp, view)
                  const line = lead ? lead.title : view === 'short' ? 'No short-term effect' : 'No long-term effect'
                  return (
                    <motion.li
                      key={id}
                      layout="position"
                      transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                      data-quiet={sc < 0.05}
                      style={{ '--i': Math.min(i, 10) } as CSSProperties}
                    >
                      <button type="button" className="rank-row" onClick={() => pickNode(id)} title={line}>
                        <Swatch state={state} />
                        <span className="rank-text">
                          <span className="rank-name">{names.get(id)}</span>
                          <span className="rank-fx">
                            <Emph text={line} />
                          </span>
                        </span>
                        <span className="rank-go" aria-hidden="true">
                          <ArrowRight />
                        </span>
                        <span className="sr-only">, {STATE_LABEL[state]}</span>
                      </button>
                    </motion.li>
                  )
                })}
              </ol>
            </div>
          ))}
        </MotionConfig>
      </section>

      {retrieved.length > 0 && (
        <section>
          <h3 className="section-title">Looked up</h3>
          <ul className="lookup">
            {retrieved.map((r, i) => (
              <li key={`${r.id}-${i}`}>
                <span className="pill" data-kind={r.type}>
                  {r.type === 'policy' ? 'Policy' : 'Precedent'}
                </span>
                <span>
                  {r.title}
                  {r.section ? <span className="lookup-section">{r.section}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
