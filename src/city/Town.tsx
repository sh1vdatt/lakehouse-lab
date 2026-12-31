import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addAfterEffect, Canvas, useThree } from '@react-three/fiber';
import { MOUSE, TOUCH, Vector3 } from 'three';
import type { PerspectiveCamera } from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { TableFacts } from '../engine/inspect';
import type { EngineEvent } from '../engine/types';
import { DistrictView } from './DistrictView';
import { layoutTown, scaleFor } from './layout';
import type { Bounds } from './layout';
import { COLORS, makeKit } from './materials';

export type TownTableProps = {
  readonly id: string;
  readonly label: string;
  readonly facts: TableFacts;
  readonly events: readonly EngineEvent[];
  readonly batch: number;
  readonly opened: readonly string[];
  readonly skipped: readonly string[];
};

type Props = {
  tables: readonly TownTableProps[];
  selected: { tableId: string; path: string } | null;
  /** Imported tables can hold files of any size. */
  fitScale: boolean;
  reducedMotion: boolean;
  isSmallScreen: boolean;
  onSelectFile: (tableId: string, path: string) => void;
  onSelectVersion: (tableId: string, version: number) => void;
  /** WebGL stopped working. */
  onLost: () => void;
};

export default function Town(props: Props) {
  const { tables, selected, fitScale, reducedMotion, isSmallScreen, onSelectFile, onSelectVersion, onLost } = props;
  const kit = useMemo(() => makeKit(), []);
  const [playing, setPlaying] = useState<ReadonlySet<string>>(new Set());
  const [skipCount, setSkipCount] = useState(0);
  const [resetCount, setResetCount] = useState(0);
  const [zoom, setZoom] = useState({ count: 0, factor: 1 });
  const wrapper = useRef<HTMLDivElement>(null);
  const isMounted = useRef(false);

  const layout = useMemo(() => {
    const [first] = tables;
    return layoutTown(tables, fitScale && first ? scaleFor(first.facts) : 1);
  }, [tables, fitScale]);

  const handlePlaying = useCallback((id: string, isPlaying: boolean) => {
    setPlaying((current) => {
      if (current.has(id) === isPlaying) return current;
      const next = new Set(current);
      if (isPlaying) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  useEffect(
    () => () => {
      for (const item of [...Object.values(kit.geometry), ...Object.values(kit.material)]) item.dispose();
    },
    [kit],
  );

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const perBuilding = Math.max(...layout.districts.map((district) => district.filesPerBuilding));
  return (
    <div className="town" ref={wrapper} data-playing={playing.size > 0}>
      <div className="town-canvas" aria-hidden="true">
        <Canvas
          flat
          frameloop="demand"
          dpr={[1, isSmallScreen ? 1.5 : 2]}
          camera={{ fov: 32, near: 1, far: 600, position: [11, 40, 40] }}
          gl={{ antialias: !isSmallScreen, powerPreference: 'default' }}
          onCreated={({ gl }) => {
            gl.domElement.tabIndex = -1;
            gl.domElement.addEventListener('webglcontextlost', () => {
              // Closing the town also ends its context, on purpose. That is not a failure.
              if (isMounted.current) onLost();
            });
          }}
        >
          <color attach="background" args={[COLORS.sky]} />
          <ambientLight intensity={1.1} color="#9db4d6" />
          <directionalLight position={[-30, 50, 25]} intensity={1.6} color="#cfe0ff" />
          <Ground bounds={layout.bounds} />
          {layout.districts.map((district, index) => {
            const table = tables[index];
            if (!table) return null;
            return (
              <DistrictView
                key={table.id}
                district={district}
                kit={kit}
                events={table.events}
                batch={table.batch}
                opened={table.opened}
                skipped={table.skipped}
                version={table.facts.version}
                selectedPath={selected?.tableId === table.id ? selected.path : null}
                showLabel={tables.length > 1}
                animate={!reducedMotion}
                skipCount={skipCount}
                onPlaying={handlePlaying}
                onSelectFile={(path) => onSelectFile(table.id, path)}
                onSelectVersion={(version) => onSelectVersion(table.id, version)}
              />
            );
          })}
          <CameraRig bounds={layout.bounds} resetCount={resetCount} zoom={zoom} />
          <Stats wrapper={wrapper} />
        </Canvas>
      </div>
      <div className="town-buttons">
        {playing.size > 0 && (
          <button type="button" onClick={() => setSkipCount((count) => count + 1)}>
            Skip
          </button>
        )}
        <button type="button" aria-label="Zoom in" onClick={() => setZoom(({ count }) => ({ count: count + 1, factor: 0.75 }))}>
          +
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => setZoom(({ count }) => ({ count: count + 1, factor: 1 / 0.75 }))}>
          −
        </button>
        <button type="button" onClick={() => setResetCount((count) => count + 1)}>
          Reset view
        </button>
      </div>
      {perBuilding > 1 && <p className="note">Too many files to draw. Each building stands for up to {perBuilding} files.</p>}
    </div>
  );
}

function Ground({ bounds }: { bounds: Bounds }) {
  const width = bounds.maxX - bounds.minX;
  const depth = -bounds.minZ + 3;
  const centerX = (bounds.minX + bounds.maxX) / 2;
  return (
    <>
      <mesh position={[centerX, -0.35, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[900, 900]} />
        <meshStandardMaterial color={COLORS.water} />
      </mesh>
      <mesh position={[centerX, -0.2, 0.9 - depth / 2]}>
        <boxGeometry args={[width + 4, 0.4, depth]} />
        <meshStandardMaterial color={COLORS.land} />
      </mesh>
    </>
  );
}

const VIEW_DIRECTION = new Vector3(0, 0.8, 0.9).normalize();

/** Drag to move, wheel or pinch to zoom. No turning and no free flying. */
function CameraRig({ bounds, resetCount, zoom }: { bounds: Bounds; resetCount: number; zoom: { count: number; factor: number } }) {
  const three = useThree();
  const { invalidate, gl, size } = three;
  const camera = three.camera as PerspectiveCamera;
  const controls = useRef<MapControls | null>(null);
  const hasMoved = useRef(false);
  const latestBounds = useRef(bounds);

  useEffect(() => {
    const map = new MapControls(camera, gl.domElement);
    map.enableRotate = false;
    map.enableDamping = false;
    map.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
    map.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_PAN };
    map.minDistance = 8;
    map.maxDistance = 260;
    const onChange = () => {
      // Keep the town in reach.
      const { minX, maxX, minZ, maxZ } = latestBounds.current;
      map.target.x = Math.min(maxX, Math.max(minX, map.target.x));
      map.target.z = Math.min(maxZ, Math.max(minZ, map.target.z));
      invalidate();
    };
    const onStart = () => {
      hasMoved.current = true;
    };
    map.addEventListener('change', onChange);
    map.addEventListener('start', onStart);
    controls.current = map;
    return () => {
      map.dispose();
      controls.current = null;
    };
  }, [camera, gl, invalidate]);

  const fit = useCallback(() => {
    const map = controls.current;
    if (!map) return;
    const { minX, maxX, minZ, maxZ } = latestBounds.current;
    const halfHeight = Math.tan((camera.fov * Math.PI) / 360);
    const forWidth = (maxX - minX + 9) / 2 / (halfHeight * (size.width / Math.max(1, size.height)));
    const forDepth = ((maxZ - minZ + 10) / 2 / halfHeight) * 0.85;
    map.target.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
    camera.position.copy(map.target).addScaledVector(VIEW_DIRECTION, Math.min(260, Math.max(forWidth, forDepth)));
    map.update();
    invalidate();
  }, [camera, size, invalidate]);

  useEffect(() => {
    latestBounds.current = bounds;
    if (!hasMoved.current) fit();
  }, [bounds, fit]);

  useEffect(() => {
    if (resetCount === 0) return;
    hasMoved.current = false;
    fit();
  }, [resetCount, fit]);

  useEffect(() => {
    const map = controls.current;
    if (zoom.count === 0 || !map) return;
    hasMoved.current = true;
    const offset = camera.position.clone().sub(map.target).multiplyScalar(zoom.factor);
    offset.setLength(Math.min(map.maxDistance, Math.max(map.minDistance, offset.length())));
    camera.position.copy(map.target).add(offset);
    map.update();
    invalidate();
  }, [zoom, camera, invalidate]);

  return null;
}

/** Lets the browser tests read how much work one frame takes, and count frames. */
function Stats({ wrapper }: { wrapper: React.RefObject<HTMLDivElement | null> }) {
  const gl = useThree((three) => three.gl);
  useEffect(() => {
    let frames = 0;
    return addAfterEffect(() => {
      if (!wrapper.current) return;
      frames++;
      wrapper.current.dataset['drawCalls'] = String(gl.info.render.calls);
      wrapper.current.dataset['frames'] = String(frames);
    });
  }, [gl, wrapper]);
  return null;
}
