import type { CSSProperties } from 'react'
import { formatDate, magnitude, magnitudeWord } from '../lib/impact'
import { useStore } from '../store'
import { ChevronLeft, ChevronRight } from './icons'
import { categoryLabel } from './text'

export function EventRail() {
  const ready = useStore((s) => s.ready)
  const events = useStore((s) => s.events)
  const total = useStore((s) => s.company?.nodes.length ?? 0)
  const activeId = useStore((s) => s.record?.id)
  const open = useStore((s) => s.railOpen)
  const toggleRail = useStore((s) => s.toggleRail)
  const playEvent = useStore((s) => s.playEvent)
  const busy = useStore((s) => s.status === 'thinking')

  if (!open) {
    return (
      <aside className="rail" data-open="false" aria-label="Past changes">
        <button
          type="button"
          className="rail-tab"
          onClick={toggleRail}
          aria-expanded={false}
          aria-label="Show past changes"
          title="Show past changes"
        >
          <ChevronRight />
          <span className="rail-tab-text" aria-hidden="true">
            Past changes
          </span>
          {events.length > 0 && (
            <span className="rail-tab-count" aria-hidden="true">
              {events.length}
            </span>
          )}
        </button>
      </aside>
    )
  }

  return (
    <aside className="rail" data-open="true" aria-label="Past changes">
      <div className="rail-head">
        <h2 className="rail-title">
          Past changes
          {events.length > 0 && <span className="rail-count">{events.length}</span>}
        </h2>
        <button
          type="button"
          className="icon-btn"
          onClick={toggleRail}
          aria-expanded={true}
          aria-label="Hide past changes"
          title="Hide past changes"
        >
          <ChevronLeft />
        </button>
      </div>

      {!ready ? (
        <p className="rail-note">Loading the company record...</p>
      ) : events.length === 0 ? (
        <p className="rail-note">No past changes are on record yet. Propose one in the box below the graph.</p>
      ) : (
        <ol className="rail-list">
          {events.map((ev, i) => {
            const m = magnitude(ev, total)
            const active = ev.id === activeId
            return (
              <li key={ev.id} style={{ '--i': i } as CSSProperties}>
                <button
                  type="button"
                  className="rail-row"
                  aria-current={active ? 'true' : undefined}
                  disabled={busy}
                  onClick={() => playEvent(ev.id)}
                >
                  <span className="row-text">
                    <span className="row-title">{ev.title}</span>
                    <span className="row-meta">
                      <span className="cat" data-cat={ev.category}>
                        {categoryLabel(ev.category)}
                      </span>
                      <span className="row-date">{formatDate(ev.date)}</span>
                    </span>
                  </span>
                  <span className="row-mag" title={`Magnitude ${m.toFixed(1)} - ${magnitudeWord(m)}`}>
                    <span className="sr-only">Magnitude </span>
                    <span className="row-mag-num">{m.toFixed(1)}</span>
                    <span className="row-meter" aria-hidden="true">
                      <i style={{ width: `${m * 10}%` }} />
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </aside>
  )
}
