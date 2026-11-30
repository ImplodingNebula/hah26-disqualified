// Text and effect arrows for every node, drawn as ordinary DOM on top of the
// canvas so they stay sharp. LabelProjector positions them each frame.

import { STATE_COLOR, effectState } from '../lib/impact'
import { useStore } from '../store'
import type { Effect } from '../types'
import { levelEls, nodeEls } from './labelEls'
import './labels.css'

/** Up = gain, down = loss; long shaft = long term, short shaft = short term. */
function Arrow({ effect, index }: { effect: Effect; index: number }) {
  const long = effect.horizon === 'long'
  const h = long ? 32 : 17
  const d = `M7.5 ${h - 1.6} V2.6 M2.6 7.6 L7.5 2.2 L12.4 7.6`
  return (
    <svg
      className="arrow"
      data-i={index}
      data-h={effect.horizon}
      data-dir={effect.polarity === 'positive' ? 'up' : 'down'}
      width="15"
      height={h}
      viewBox={`0 0 15 ${h}`}
      style={{ color: STATE_COLOR[effectState(effect)] }}
    >
      <path className="arrow-back" d={d} fill="none" strokeWidth="5.6" strokeLinecap="round" strokeLinejoin="round" />
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={long ? undefined : '3.4 3'}
      />
    </svg>
  )
}

export function Labels() {
  const nodes = useStore((s) => s.nodes)
  const playback = useStore((s) => s.playback)
  const levels = useStore((s) => s.company?.levels)
  const view = useStore((s) => s.view)

  return (
    <div className="labels" data-view={view} aria-hidden="true">
      {levels?.map((l) => (
        <div
          key={l.id}
          className="stratum-label"
          ref={(el) => {
            if (el) levelEls.set(l.id, el)
            else levelEls.delete(l.id)
          }}
        >
          {l.name}
        </div>
      ))}
      {nodes.map((n) => {
        const imp = playback?.nodes.get(n.id)
        return (
          <div
            key={n.id}
            className="node-label"
            data-kind={n.kind}
            data-hits="0"
            ref={(el) => {
              if (el) nodeEls.set(n.id, el)
              else nodeEls.delete(n.id)
            }}
          >
            {imp && (
              <div className="arrows">
                {imp.effects.map((e, i) => (
                  <Arrow key={e.id} effect={e} index={i} />
                ))}
              </div>
            )}
            <span className="name">{n.name}</span>
          </div>
        )
      })}
    </div>
  )
}
