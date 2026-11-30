import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useEffect } from 'react'
import { useStore } from '../store'
import { ChangeSummary } from './ChangeSummary'
import { NodeDetail } from './NodeDetail'

/**
 * The right-hand panel. It only exists while there is something to say: a
 * selected node, or an active change. Otherwise the graph has the space.
 */
export function Inspector() {
  const ready = useStore((s) => s.ready)
  const recordId = useStore((s) => s.record?.id)
  const selectedId = useStore((s) => s.selectedId)
  const open = ready && (!!recordId || !!selectedId)

  // Escape steps back one level: unit detail -> change summary -> closed.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable))
        return
      // An open legend closes itself on Escape; let it have the key.
      if (document.querySelector('.chip-tool[aria-expanded="true"]')) return
      const st = useStore.getState()
      if (st.placing) return
      if (st.selectedId) st.pickNode(null)
      else if (st.record) st.clearRecord()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {open && (
          <motion.aside
            key="inspector"
            className="insp"
            aria-label="Details"
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1, transition: { duration: 0.38, ease: [0.16, 1, 0.3, 1] } }}
            exit={{ x: 40, opacity: 0, transition: { duration: 0.18, ease: 'easeIn' } }}
          >
            {selectedId ? <NodeDetail key={selectedId} id={selectedId} /> : <ChangeSummary key={recordId} />}
          </motion.aside>
        )}
      </AnimatePresence>
    </MotionConfig>
  )
}
