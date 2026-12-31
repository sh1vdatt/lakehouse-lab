import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addAfterEffect, Canvas, useThree } from '@react-three/fiber';
import { ExtrudeGeometry, MOUSE, Object3D, Shape, TOUCH, Vector3 } from 'three';
import type { BufferGeometry, DirectionalLight, InstancedMesh, PerspectiveCamera } from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { TableFacts } from '../engine/inspect';
import type { EngineEvent } from '../engine/types';
import { DistrictView } from './DistrictView';
import { fitView, layoutTown, scaleFor } from './layout';
import type { Bounds } from './layout';
import { COLORS, makeKit } from './materials';
import type { Kit } from './materials';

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
          shadows={isSmallScreen ? false : 'percentage'}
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
          <color attach="background" args={[COLORS.water]} />
          <Sun bounds={layout.bounds} />
          <Ground bounds={layout.bounds} kit={kit} />
          <Ripples bounds={layout.bounds} kit={kit} />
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

/**
 * A warm sun and a cool sky. On flat ground they add up to almost white (a total near π),
 * so the colours there stay close to the ones in COLORS.
 */
function Sun({ bounds }: { bounds: Bounds }) {
  const light = useRef<DirectionalLight>(null);
  const x = (bounds.minX + bounds.maxX) / 2;
  const z = (bounds.minZ + bounds.maxZ) / 2;
  const reach = Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2 + 4;

  useLayoutEffect(() => {
    if (!light.current) return;
    const { shadow, target } = light.current;
    target.position.set(x, 0, z);
    target.updateMatrixWorld();
    Object.assign(shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 4 });
    shadow.camera.updateProjectionMatrix();
  }, [x, z, reach]);

  return (
    <>
      <ambientLight intensity={1.96} color="#f6f3ff" />
      <directionalLight
        ref={light}
        position={[x + SUN.x * reach * 2, SUN.y * reach * 2, z + SUN.z * reach * 2]}
        intensity={1.5}
        color="#fffaf0"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-normalBias={0.05}
        shadow-radius={2}
      />
    </>
  );
}

const SUN = new Vector3(-30, 50, 25).normalize();
const SHORE_Z = 0.9;

/** Land on a stone quay. */
function Ground({ bounds, kit }: { bounds: Bounds; kit: Kit }) {
  const width = bounds.maxX - bounds.minX + 4;
  const depth = -bounds.minZ + 3;
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const land = useMemo(() => slab(width, depth, 0.3), [width, depth]);
  const quay = useMemo(() => slab(width + 0.9, depth + 0.9, 0.5), [width, depth]);
  useEffect(() => () => land.dispose(), [land]);
  useEffect(() => () => quay.dispose(), [quay]);
  const { material } = kit;
  return (
    <>
      <mesh position={[centerX, WATER_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} material={material.water} receiveShadow>
        <planeGeometry args={[900, 900]} />
      </mesh>
      <mesh geometry={quay} material={material.stone} position={[centerX, -0.55, SHORE_Z - depth / 2]} castShadow receiveShadow />
      <mesh geometry={land} material={material.land} position={[centerX, -0.3, SHORE_Z - depth / 2]} receiveShadow />
    </>
  );
}

const WATER_Y = -0.35;

/** A flat piece with round corners, each a little different. It stands on y = 0. */
function slab(width: number, depth: number, height: number): BufferGeometry {
  const [x, y] = [width / 2, depth / 2];
  const [a, b, c, d] = [1.6, 2.2, 3, 2.4];
  const shape = new Shape();
  shape.moveTo(-x + a, -y);
  shape.lineTo(x - b, -y);
  shape.quadraticCurveTo(x, -y, x, -y + b);
  shape.lineTo(x, y - c);
  shape.quadraticCurveTo(x, y, x - c, y);
  shape.lineTo(-x + d, y);
  shape.quadraticCurveTo(-x, y, -x, y - d);
  shape.lineTo(-x, -y + a);
  shape.quadraticCurveTo(-x, -y, -x + a, -y);
  return new ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

const RIPPLES = 260;

/** Short waves around the land. Their places come from a fixed rule, so they never jump. */
function Ripples({ bounds, kit }: { bounds: Bounds; kit: Kit }) {
  const mesh = useRef<InstancedMesh>(null);
  const invalidate = useThree((three) => three.invalidate);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const spot = new Object3D();
    const [width, depth] = [bounds.maxX - bounds.minX + 90, bounds.maxZ - bounds.minZ + 70];
    let count = 0;
    for (let index = 1; index <= RIPPLES; index++) {
      // The R2 sequence spreads points evenly without making rows.
      const x = bounds.minX - 45 + ((index * 0.7548776662466927) % 1) * width;
      const z = bounds.minZ - 40 + ((index * 0.5698402909980532) % 1) * depth;
      const isOnLand = x > bounds.minX - 4 && x < bounds.maxX + 4 && z > bounds.minZ - 4 && z < 2;
      if (isOnLand) continue;
      spot.position.set(x, WATER_Y + 0.02, z);
      spot.scale.setScalar(1.3 + (index % 4) * 0.35);
      spot.updateMatrix();
      mesh.current.setMatrixAt(count, spot.matrix);
      count++;
    }
    mesh.current.count = count;
    mesh.current.instanceMatrix.needsUpdate = true;
    invalidate();
  }, [bounds, invalidate]);
  return <instancedMesh ref={mesh} args={[kit.geometry.ripple, kit.material.ripple, RIPPLES]} frustumCulled={false} />;
}

/** Looking down, and turned a little, so every building shows its front and one side. */
const [DOWN, TURN] = [(42 * Math.PI) / 180, (10 * Math.PI) / 180];
const VIEW_DIRECTION = [Math.sin(TURN) * Math.cos(DOWN), Math.sin(DOWN), Math.cos(TURN) * Math.cos(DOWN)] as const;

/** The buttons lie over the top of the picture. */
const BUTTONS_PX = 56;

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
      const inside = new Vector3(Math.min(maxX, Math.max(minX, map.target.x)), map.target.y, Math.min(maxZ, Math.max(minZ, map.target.z)));
      // The camera moves with its target, or the view would start to turn.
      camera.position.add(inside.clone().sub(map.target));
      map.target.copy(inside);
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
    const height = Math.max(1, size.height);
    const view = fitView(latestBounds.current, VIEW_DIRECTION, camera.fov, size.width / height, Math.min(0.3, BUTTONS_PX / height));
    map.target.set(...view.target);
    camera.position.copy(map.target).addScaledVector(new Vector3(...VIEW_DIRECTION), Math.min(map.maxDistance, view.distance));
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
