import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useState } from 'react'
import type { SyntheticEvent } from 'react'
import { useStore } from '../store'
import type { View } from '../types'
import { Close, Replay, Thinking } from './icons'
import { Legend } from './Legend'

const VIEWS: { value: View; label: string }[] = [
  { value: 'net', label: 'Net effect' },
  { value: 'short', label: '3 months' },
  { value: 'long', label: '2 years' },
]

function TimeControl() {
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const playing = useStore((s) => s.playing)
  const replay = useStore((s) => s.replay)

  return (
    <div className="dock-controls">
      <div className="seg" role="radiogroup" aria-label="Colour the graph by">
        {VIEWS.map((v) => (
          <label key={v.value} className="seg-opt">
            <input
              type="radio"
              name="view"
              value={v.value}
              checked={view === v.value}
              onChange={() => setView(v.value)}
            />
            <span>{v.label}</span>
          </label>
        ))}
      </div>
      <button type="button" className="btn" onClick={replay} disabled={playing}>
        <Replay />
        {playing ? 'Playing...' : 'Replay'}
      </button>
    </div>
  )
}

export function Dock() {
  const ready = useStore((s) => s.ready)
  const status = useStore((s) => s.status)
  const message = useStore((s) => s.message)
  const suggestions = useStore((s) => s.suggestions)
  const hasRecord = useStore((s) => !!s.record)
  const selected = useStore((s) => !!s.selectedId)
  const placing = useStore((s) => !!s.placing)
  const propose = useStore((s) => s.propose)
  const dismissMessage = useStore((s) => s.dismissMessage)
  const [text, setText] = useState('')

  const thinking = status === 'thinking'
  const locked = thinking || placing || !ready
  // The right-hand column is taken while the inspector or the placement panel is showing.
  const sideOpen = hasRecord || selected || placing
  const fresh = !hasRecord && !selected && !placing && !thinking && status !== 'error'

  const submit = (e: SyntheticEvent) => {
    e.preventDefault()
    if (!locked && text.trim()) void propose(text)
  }

  const run = (prompt: string) => {
    setText(prompt)
    void propose(prompt)
  }

  return (
    <div className="dock" data-side={sideOpen ? 'open' : 'closed'}>
      <div className="dock-inner">
        <MotionConfig reducedMotion="user">
          <AnimatePresence initial={false}>
            {hasRecord && (
              <motion.div
                key="time"
                className="dock-row"
                initial={{ height: 0, opacity: 0, y: 8 }}
                animate={{ height: 'auto', opacity: 1, y: 0 }}
                exit={{ height: 0, opacity: 0, y: 8 }}
                transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              >
                <TimeControl />
              </motion.div>
            )}
          </AnimatePresence>
        </MotionConfig>

        <form className="propose" data-thinking={thinking} onSubmit={submit}>
          <label className="sr-only" htmlFor="proposal">
            Propose a change
          </label>
          <input
            id="proposal"
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Propose a change, e.g. merge QA into Core Platform"
            autoComplete="off"
            spellCheck={false}
            disabled={locked}
            maxLength={400}
          />
          <button type="submit" className="btn btn-primary" disabled={locked || !text.trim()}>
            {thinking ? 'Tracing...' : 'Simulate'}
          </button>
        </form>

        <div className="dock-status" aria-live="polite">
          {fresh ? <span className="dock-hint">Pick a past change, click a team, or propose your own.</span> : null}
          {thinking && !placing ? <Thinking label="Tracing the impact through the company..." /> : null}
          {placing && !thinking ? (
            <span className="dock-hint">Finish placing the new team on the right, or cancel it, to propose something else.</span>
          ) : null}
          {status === 'error' && message ? (
            <div className="dock-error" role="alert">
              <span>{message}</span>
              <button type="button" className="icon-btn" onClick={dismissMessage} aria-label="Dismiss this message">
                <Close />
              </button>
            </div>
          ) : null}
        </div>

        <div className="dock-foot">
          {suggestions.length > 0 && (
            <div className="suggest">
              <span className="suggest-label" id="saved-label">
                Try
              </span>
              <ul aria-labelledby="saved-label">
                {suggestions.map((s) => (
                  <li key={s.prompt}>
                    <button
                      type="button"
                      className="chip"
                      disabled={locked}
                      onClick={() => run(s.prompt)}
                      title={`${s.prompt}${s.addsNode ? ' (adds a new team: you choose where it sits)' : ''}`}
                    >
                      {s.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Legend />
        </div>
      </div>
    </div>
  )
}
