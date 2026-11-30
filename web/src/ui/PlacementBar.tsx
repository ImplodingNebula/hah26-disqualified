import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useStore } from '../store'
import { Thinking } from './icons'

/** Shown in the right-hand column while a proposed team is being placed, so the graph stays clickable. */
export function PlacementBar() {
  const placing = useStore((s) => s.placing)
  const levels = useStore((s) => s.company?.levels)
  const parentName = useStore((s) => s.nodes.find((n) => n.id === s.placing?.parent)?.name)
  const thinking = useStore((s) => s.status === 'thinking')
  const setPlacingLevel = useStore((s) => s.setPlacingLevel)
  const confirmPlacement = useStore((s) => s.confirmPlacement)
  const cancelPlacement = useStore((s) => s.cancelPlacement)

  // A new unit cannot sit on the top level: it has to answer to someone.
  const choices = levels?.filter((l) => l.id >= 1) ?? []

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {placing && levels && (
          <motion.div
            key="place"
            className="place-wrap"
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1, transition: { duration: 0.38, ease: [0.16, 1, 0.3, 1] } }}
            exit={{ x: 40, opacity: 0, transition: { duration: 0.18, ease: 'easeIn' } }}
          >
            <section className="place" aria-labelledby="place-title">
              <h2 id="place-title" className="insp-title">
                Place {placing.proposal.name}
              </h2>
              <p className="insp-meta">
                <span className="pill">New {placing.proposal.kind}</span>
                {placing.proposal.headcount} people
              </p>
              <p className="insp-lede">{placing.proposal.description}</p>

              <ol className="place-steps">
                <li>
                  <span className="place-step">Choose its level</span>
                  <div className="seg" role="radiogroup" aria-label="Org level for the new team">
                    {choices.map((l) => (
                      <label key={l.id} className="seg-opt">
                        <input
                          type="radio"
                          name="place-level"
                          value={l.id}
                          checked={placing.level === l.id}
                          disabled={thinking}
                          onChange={() => setPlacingLevel(l.id)}
                        />
                        <span>{l.name}</span>
                      </label>
                    ))}
                  </div>
                </li>
                <li>
                  <span className="place-step">Click who it answers to in the graph</span>
                  <span className="place-parent">
                    Answers to <strong>{parentName ?? 'nobody yet'}</strong>
                  </span>
                </li>
              </ol>

              <div className="place-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void confirmPlacement()}
                  disabled={thinking}
                >
                  {thinking ? 'Tracing...' : 'Place and simulate'}
                </button>
                <button type="button" className="btn" onClick={cancelPlacement} disabled={thinking}>
                  Cancel
                </button>
              </div>
              {thinking ? <Thinking label="Tracing the impact through the company..." /> : null}
            </section>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  )
}
