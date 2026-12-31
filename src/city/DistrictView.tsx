import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { Object3D } from 'three';
import type { BufferGeometry, Color, Group, InstancedMesh, Material } from 'three';
import type { EngineEvent } from '../engine/types';
import { choreograph, FINAL_FRAME, frameAt } from './choreography';
import type { Frame, Plan } from './choreography';
import { baysOf, BUILDING_HEIGHT, lookOf } from './layout';
import type { District, Look, Plot } from './layout';
import { labelTexture } from './materials';
import type { Kit } from './materials';
import { paintOf } from './paint';

export type DistrictProps = {
  district: District;
  kit: Kit;
  events: readonly EngineEvent[];
  /** Goes up with each batch of events. */
  batch: number;
  /** The files the last query opened and skipped, while the result is still current. */
  opened: readonly string[];
  skipped: readonly string[];
  version: number;
  selectedPath: string | null;
  showLabel: boolean;
  animate: boolean;
  /** Changes when the user presses Skip. */
  skipCount: number;
  onPlaying: (id: string, isPlaying: boolean) => void;
  onSelectFile: (path: string) => void;
  onSelectVersion: (version: number) => void;
};

const MAX_CRANES = 12;
const NO_PLAN: Plan = { steps: [], duration: 0 };
const ROOF_PITCH = 0.42;

type Layer =
  | 'walls' | 'gables' | 'roofs' | 'fronts'
  | 'shut' | 'shutRoofs' | 'shutFronts'
  | 'timber' | 'orphans' | 'scaffolds' | 'empty'
  | 'opened' | 'skipped'
  | 'posts' | 'broken' | 'pavilions' | 'pavilionRoofs'
  | 'masts' | 'arms' | 'cables';

type Size = readonly [x: number, y: number, z: number];

/** Scratch object for building matrices. */
const spot = new Object3D();

/** One table: its buildings, its pier and whatever is moving there. */
export function DistrictView(props: DistrictProps) {
  const { district, kit, events, batch, opened, skipped, version, selectedPath, showLabel, animate, skipCount, onPlaying, onSelectFile, onSelectVersion } = props;
  const invalidate = useThree((three) => three.invalidate);
  const layers = useRef(new Map<Layer, InstancedMesh>());
  const picks = useRef(new Map<Layer, (Plot | number)[]>());
  const courier = useRef<Group>(null);
  const barge = useRef<Group>(null);
  const play = useRef<{ plan: Plan; start: number } | null>(null);
  const seen = useRef({ batch, skipCount });

  const plotOf = useMemo(() => {
    const map = new Map<string, Plot>();
    for (const plot of district.plots) for (const file of plot.files) map.set(file.path, plot);
    return map;
  }, [district.plots]);

  const draw = useCallback(
    (frame: Frame) => {
      const counts = new Map<Layer, number>();
      for (const list of picks.current.values()) list.length = 0;
      const place = (layer: Layer, x: number, y: number, z: number, size: Size, extra: { pick?: Plot | number; tilt?: number; color?: Color } = {}) => {
        const mesh = layers.current.get(layer);
        const index = counts.get(layer) ?? 0;
        if (!mesh || index >= mesh.instanceMatrix.count) return;
        spot.position.set(x, y, z);
        spot.scale.set(...size);
        spot.rotation.set(0, 0, extra.tilt ?? 0);
        spot.updateMatrix();
        mesh.setMatrixAt(index, spot.matrix);
        if (extra.color) mesh.setColorAt(index, extra.color);
        counts.set(layer, index + 1);
        if (extra.pick !== undefined) {
          const list = picks.current.get(layer) ?? [];
          list[index] = extra.pick;
          picks.current.set(layer, list);
        }
      };

      for (const plot of district.plots) {
        const { x, z, side, key } = plot;
        if (frame.hidden.has(key)) continue;
        const pick = { pick: plot };
        const look = lookInFrame(plot, frame);
        const height = BUILDING_HEIGHT * Math.max(0.05, frame.growth.get(key) ?? 1);
        const front = z + side / 2 + 0.015;
        const bays = baysOf(plot);
        const bay = side / bays;
        const eachBay = (action: (middle: number) => void) => {
          for (let index = 0; index < bays; index++) action(x - side / 2 + bay * (index + 0.5));
        };
        switch (look) {
          case 'lit': {
            const paint = kit.paints[paintOf(plot.index)] ?? kit.paints[0];
            const wall = { pick: plot, ...(paint ? { color: paint.wall } : {}) };
            const roof = { pick: plot, ...(paint ? { color: paint.roof } : {}) };
            const rise = bay * ROOF_PITCH;
            place('walls', x, height / 2, z, [side, height, side], wall);
            eachBay((middle) => {
              place('gables', middle, height, z, [bay, rise, side], wall);
              place('roofs', middle, height, z, [bay, rise, side], roof);
              place('fronts', middle, height / 2, front, [bay, height, 1]);
            });
            break;
          }
          case 'dark':
            place('shut', x, height / 2, z, [side, height, side], pick);
            place('shutRoofs', x, height + 0.05, z, [side + 0.12, 0.1, side + 0.12], pick);
            eachBay((middle) => place('shutFronts', middle, height / 2, front, [bay, height, 1]));
            break;
          case 'unfinished':
            place('timber', x, height / 2, z, [side, height, side], pick);
            break;
          case 'scaffold':
            place('orphans', x, height / 2, z, [side, height, side], pick);
            place('scaffolds', x, height * 0.6, z, [side + 0.4, height * 1.2, side + 0.4], pick);
            break;
          case 'empty':
            place('empty', x, 0.03, z, [side, 1, side], pick);
            break;
        }
      }

      if (frame.showMarks || frame.courier?.leg === 'town') {
        const until = frame.courier?.leg === 'town' ? frame.courier.position : Infinity;
        const mark = (layer: Layer, path: string) => {
          const plot = plotOf.get(path);
          if (!plot) return;
          const size = Math.min(1.5, Math.max(0.55, plot.side * 0.5));
          place(layer, plot.x, roofTop(plot) + 0.08, plot.z, [size, size, size]);
        };
        opened.forEach((path, index) => {
          if (index <= until) mark('opened', path);
        });
        for (const path of skipped) mark('skipped', path);
      }

      // Many commits share the same pier, so their posts get thinner.
      const [first, second] = district.posts;
      const thin = first && second ? Math.min(1, (second.z - first.z) / 0.4) : 1;
      for (const post of district.posts) {
        if (post.version > frame.lastPost) continue;
        const pick = { pick: post.version };
        const drop = frame.fallingPost?.version === post.version ? (1 - frame.fallingPost.progress) * 5 : 0;
        place(post.isBroken ? 'broken' : 'posts', post.x - 0.85, 0.5 + drop, post.z, [thin, 0.9, thin], { ...pick, tilt: post.isBroken ? 0.9 : 0 });
        if (post.hasCheckpoint) {
          place('pavilions', post.x + 0.75, 0.4 + drop, post.z, [0.62, 0.66, 0.62], pick);
          place('pavilionRoofs', post.x + 0.75, 0.98 + drop, post.z, [0.95, 0.5, 0.95], pick);
        }
      }

      for (const path of frame.crane.slice(0, MAX_CRANES)) {
        const plot = plotOf.get(path);
        if (!plot) continue;
        const reach = Math.max(1.5, plot.side * 0.8);
        const edge = plot.x + plot.side / 2 + 0.4;
        const top = 4.2;
        place('masts', edge, top / 2, plot.z, [0.26, top, 0.26]);
        place('arms', edge - reach / 2 + 0.5, top, plot.z, [reach + 1, 0.2, 0.24]);
        const roof = BUILDING_HEIGHT * (frame.growth.get(path) ?? 1);
        place('cables', edge - reach * 0.85, (top + roof) / 2, plot.z, [0.05, top - roof, 0.05]);
      }

      for (const [layer, mesh] of layers.current) {
        mesh.count = counts.get(layer) ?? 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        // Three.js caches this for clicks, so it must forget the old positions.
        mesh.boundingSphere = null;
      }
      placeCourier(courier.current, frame, district, plotOf);
      if (barge.current) {
        barge.current.visible = frame.barge !== null;
        barge.current.position.set(district.centerX - 12 + (frame.barge?.progress ?? 0) * 24, -0.3, 3);
      }
    },
    [district, kit, opened, skipped, plotOf],
  );

  useLayoutEffect(() => {
    const isNewBatch = seen.current.batch !== batch;
    const isSkipped = seen.current.skipCount !== skipCount;
    seen.current = { batch, skipCount };
    if (isNewBatch || isSkipped) {
      const plan = isNewBatch && animate ? choreograph(events) : NO_PLAN;
      play.current = plan.duration > 0 ? { plan, start: performance.now() } : null;
      onPlaying(district.id, play.current !== null);
    }
    draw(play.current ? frameAt(play.current.plan, performance.now() - play.current.start) : FINAL_FRAME);
    invalidate();
  }, [batch, skipCount, animate, events, district.id, draw, invalidate, onPlaying]);

  useEffect(() => () => onPlaying(district.id, false), [district.id, onPlaying]);

  useFrame(() => {
    if (!play.current) return;
    const { plan, start } = play.current;
    const elapsed = performance.now() - start;
    if (elapsed >= plan.duration) {
      play.current = null;
      onPlaying(district.id, false);
    }
    draw(frameAt(plan, elapsed));
    invalidate();
  });

  const { geometry, material } = kit;
  const buildings = capacity(district.plots.length);
  const bays = capacity(district.plots.reduce((total, plot) => total + baysOf(plot), 0));
  const posts = capacity(district.posts.length);
  const layer = (name: Layer, shape: BufferGeometry, surface: Material, size: number, onPick?: (pick: Plot | number) => void) => (
    <instancedMesh
      key={`${name}-${size}`}
      ref={(mesh) => {
        if (!mesh) return;
        layers.current.set(name, mesh);
        return () => {
          layers.current.delete(name);
        };
      }}
      args={[shape, surface, size]}
      frustumCulled={false}
      castShadow={!NO_SHADOW.has(name)}
      receiveShadow={!NO_SHADOW.has(name)}
      {...(onPick
        ? {
            onClick: (event: ThreeEvent<MouseEvent>) => {
              // Dragging the map must not select.
              if (event.delta > 4 || event.instanceId === undefined) return;
              const pick = picks.current.get(name)?.[event.instanceId];
              if (pick === undefined) return;
              event.stopPropagation();
              onPick(pick);
            },
          }
        : {})}
    />
  );
  const pickFile = (pick: Plot | number) => {
    if (typeof pick !== 'number') onSelectFile(pick.key);
  };
  const pickVersion = (pick: Plot | number) => {
    if (typeof pick === 'number') onSelectVersion(pick);
  };

  const selected = selectedPath === null ? undefined : plotOf.get(selectedPath);
  const lamp = district.posts.find((post) => post.version === version);
  return (
    <group>
      {layer('walls', geometry.box, material.wall, buildings, pickFile)}
      {layer('gables', geometry.gable, material.wall, bays, pickFile)}
      {layer('roofs', geometry.roof, material.roof, bays, pickFile)}
      {layer('fronts', geometry.front, material.litFront, bays)}
      {layer('shut', geometry.box, material.shut, buildings, pickFile)}
      {layer('shutRoofs', geometry.box, material.shutRoof, buildings, pickFile)}
      {layer('shutFronts', geometry.front, material.shutFront, bays)}
      {layer('timber', geometry.timber, material.timber, buildings, pickFile)}
      {layer('orphans', geometry.box, material.orphan, buildings, pickFile)}
      {layer('scaffolds', geometry.timber, material.steel, buildings, pickFile)}
      {layer('empty', geometry.outline, material.outline, buildings, pickFile)}
      {layer('opened', geometry.pin, material.query, buildings)}
      {layer('skipped', geometry.cross, material.skipped, buildings)}
      {layer('posts', geometry.post, material.post, posts, pickVersion)}
      {layer('broken', geometry.post, material.broken, posts, pickVersion)}
      {layer('pavilions', geometry.box, material.paper, posts, pickVersion)}
      {layer('pavilionRoofs', geometry.hat, material.log, posts, pickVersion)}
      {layer('masts', geometry.box, material.steel, MAX_CRANES)}
      {layer('arms', geometry.box, material.steel, MAX_CRANES)}
      {layer('cables', geometry.box, material.ink, MAX_CRANES)}

      <Pier district={district} kit={kit} />
      {lamp && (
        <group position={[lamp.x, 0, lamp.z]}>
          <mesh geometry={geometry.post} material={material.post} position={[0, 0.5, 0]} scale={[0.7, 1, 0.7]} />
          <mesh geometry={geometry.ball} material={material.lamp} position={[0, 1.2, 0]} />
          <mesh geometry={geometry.ball} material={material.halo} position={[0, 1.2, 0]} scale={1.9} />
        </group>
      )}
      {selected && (
        <mesh geometry={geometry.outline} material={material.selected} renderOrder={1} position={[selected.x, 0.06, selected.z]} scale={[selected.side + 0.5, 1, selected.side + 0.5]} />
      )}
      <group ref={courier} visible={false}>
        <mesh geometry={geometry.pawn} material={material.query} scale={1.5} castShadow />
      </group>
      <group ref={barge} visible={false}>
        <mesh geometry={geometry.hull} material={material.wood} castShadow />
        <mesh geometry={geometry.box} material={material.shut} position={[-1.1, 0.9, 0]} scale={[1, 0.8, 1]} castShadow />
        <mesh geometry={geometry.box} material={material.shut} position={[0.2, 0.8, 0]} scale={[1, 0.6, 1]} castShadow />
      </group>
      {showLabel && <DistrictLabel text={district.label} x={district.centerX} z={district.pierLength + 3.4} />}
    </group>
  );
}

const NO_SHADOW: ReadonlySet<Layer> = new Set<Layer>(['fronts', 'shutFronts', 'empty', 'opened', 'skipped']);

function roofTop(plot: Plot): number {
  return lookOf(plot) === 'lit' ? BUILDING_HEIGHT + (plot.side / baysOf(plot)) * ROOF_PITCH * 1.2 : BUILDING_HEIGHT + 0.12;
}

function Pier({ district, kit }: { district: District; kit: Kit }) {
  const { centerX, pierLength } = district;
  const length = pierLength + 1.2;
  const { geometry, material } = kit;
  // One plank is about a third of a unit, however long the pier is.
  const deck = useMemo(() => {
    const plane = geometry.front.clone().rotateX(-Math.PI / 2);
    const uv = plane.getAttribute('uv');
    for (let index = 0; index < uv.count; index++) uv.setY(index, uv.getY(index) * Math.round(length * 3));
    return plane;
  }, [geometry, length]);
  useEffect(() => () => deck.dispose(), [deck]);
  const middle = pierLength / 2 + 0.8;
  return (
    <>
      <mesh geometry={geometry.box} material={material.post} position={[centerX, -0.03, middle]} scale={[2.6, 0.18, length]} castShadow />
      <mesh geometry={deck} material={material.deck} position={[centerX, 0.07, middle]} scale={[2.6, 1, length]} receiveShadow />
    </>
  );
}

/** Stays the same size on screen, however far away the camera is. */
const LABEL_HEIGHT = 0.042;

function DistrictLabel({ text, x, z }: { text: string; x: number; z: number }) {
  const { texture, ratio } = useMemo(() => labelTexture(text), [text]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <sprite position={[x, 0.4, z]} scale={[LABEL_HEIGHT * ratio, LABEL_HEIGHT, 1]}>
      <spriteMaterial map={texture} depthTest={false} sizeAttenuation={false} />
    </sprite>
  );
}

/** Mesh sizes are fixed when they are made, so round up and remake them only now and then. */
function capacity(count: number): number {
  return 2 ** Math.ceil(Math.log2(Math.max(16, count)));
}

function lookInFrame(plot: Plot, frame: Frame): Look {
  if (frame.stillLit.has(plot.key)) return 'lit';
  if (frame.standing.has(plot.key)) return 'dark';
  if (frame.notLitYet.has(plot.key)) return 'unfinished';
  return lookOf(plot);
}

function placeCourier(group: Group | null, frame: Frame, district: District, plotOf: ReadonlyMap<string, Plot>) {
  if (!group) return;
  const { courier } = frame;
  group.visible = courier !== null;
  if (courier === null) return;
  if (courier.leg === 'pier') {
    const from = district.posts.find((post) => post.version === courier.from)?.z ?? 1;
    const to = district.posts.find((post) => post.version === courier.to)?.z ?? 1;
    group.position.set(district.centerX, 0.07, from + (to - from) * courier.progress);
    return;
  }
  const index = Math.floor(courier.position);
  const here = plotOf.get(courier.stops[index] ?? '');
  const next = plotOf.get(courier.stops[index + 1] ?? '') ?? here;
  if (!here || !next) return;
  const share = courier.position - index;
  const height = roofTop(here) + (roofTop(next) - roofTop(here)) * share;
  group.position.set(here.x + (next.x - here.x) * share, height, here.z + (next.z - here.z) * share);
}
