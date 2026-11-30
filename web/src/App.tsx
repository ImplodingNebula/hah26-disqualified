import { Suspense, lazy, useEffect } from 'react'
import { Labels } from './scene/Labels'
import { useStore } from './store'
import { Dock } from './ui/Dock'
import { EventRail } from './ui/EventRail'
import { Inspector } from './ui/Inspector'
import { PlacementBar } from './ui/PlacementBar'
import { TopBar } from './ui/TopBar'
import { ViewControls } from './ui/ViewControls'
import './ui/ui.css'

// The 3D scene is loaded after the panels so they paint first.
const Scene = lazy(() => import('./scene/Scene'))

export default function App() {
  const init = useStore((s) => s.init)
  const railOpen = useStore((s) => s.railOpen)
  // The right-hand panel exists only while there is something to show in it.
  const inspector = useStore((s) => !!(s.selectedId || s.record || s.placing))
  useEffect(() => {
    void init()
  }, [init])

  return (
    <div className="app" data-rail={railOpen ? 'open' : 'closed'} data-inspector={inspector ? 'open' : 'closed'}>
      <Suspense fallback={null}>
        <Scene />
      </Suspense>
      <Labels />
      <TopBar />
      <ViewControls />
      <EventRail />
      <Inspector />
      <PlacementBar />
      <Dock />
    </div>
  )
}
