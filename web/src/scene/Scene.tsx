// The 3D impact graph. Loaded lazily so the panels paint first.

import { Canvas } from '@react-three/fiber'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import { useStore } from '../store'
import { Conductor } from './Conductor'
import { Edges } from './Edges'
import { Beacons } from './Beacon'
import { Background, Floor, Strata } from './Ground'
import { LabelProjector } from './LabelProjector'
import { Nodes } from './Nodes'
import { Rig } from './Rig'
import { viewBus } from './view'

export default function Scene() {
  const ready = useStore((s) => s.ready)
  const pickNode = useStore((s) => s.pickNode)
  return (
    <div
      className="scene"
      onContextMenu={(e) => e.preventDefault()}
      onDoubleClick={() => {
        // Double-click on empty space puts the view back.
        if (!useStore.getState().hoveredId) viewBus.reset++
      }}
    >
      <Canvas
        flat
        dpr={[1, 1.5]}
        camera={{ fov: 30, near: 0.5, far: 400, position: [0, 30, 60] }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        onPointerMissed={() => pickNode(null)}
      >
        <Conductor />
        <Background />
        <Floor />
        {ready && (
          <>
            <Strata />
            <Edges />
            <Nodes />
            <Beacons />
          </>
        )}
        <Rig />
        <LabelProjector />
        <EffectComposer multisampling={4}>
          <Bloom mipmapBlur intensity={0.95} luminanceThreshold={0.7} luminanceSmoothing={0.25} radius={0.72} />
        </EffectComposer>
      </Canvas>
    </div>
  )
}
