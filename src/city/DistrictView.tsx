import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { Object3D } from 'three';
import type { BufferGeometry, Group, InstancedMesh, Material, Mesh } from 'three';
import type { EngineEvent } from '../engine/types';
import { choreograph, FINAL_FRAME, frameAt } from './choreography';
import type { Frame, Plan } from './choreography';
import { BUILDING_HEIGHT, lookOf } from './layout';
import type { District, Look, Plot } from './layout';
import { labelTexture } from './materials';
import type { Kit } from './materials';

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

type Layer = 'lit' | 'litRoof' | 'dark' | 'darkRoof' | 'unfinished' | 'scaffold' | 'empty' | 'opened' | 'skippedA' | 'skippedB' | 'posts' | 'broken' | 'pavilions' | 'pavilionRoofs' | 'masts' | 'arms';

/** Scratch object for building matrices. */
const spot = new Object3D();

/** One table: its buildings, its pier and whatever is moving there. */
export function DistrictView(props: DistrictProps) {
  const { district, kit, events, batch, opened, skipped, version, selectedPath, showLabel, animate, skipCount, onPlaying, onSelectFile, onSelectVersion } = props;
  const invalidate = useThree((three) => three.invalidate);
  const layers = useRef(new Map<Layer, InstancedMesh>());
  const picks = useRef(new Map<Layer, (Plot | number)[]>());
  const courier = useRef<Group>(null);
  const barge = useRef<Mesh>(null);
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
      const place = (layer: Layer, x: number, y: number, z: number, scale: readonly [number, number, number], pick?: Plot | number, tilt = 0) => {
        const mesh = layers.current.get(layer);
        const index = counts.get(layer) ?? 0;
        if (!mesh || index >= mesh.instanceMatrix.count) return;
        spot.position.set(x, y, z);
        spot.scale.set(...scale);
        spot.rotation.set(0, 0, tilt);
        spot.updateMatrix();
        mesh.setMatrixAt(index, spot.matrix);
        counts.set(layer, index + 1);
        if (pick !== undefined) {
          const list = picks.current.get(layer) ?? [];
          list[index] = pick;
          picks.current.set(layer, list);
        }
      };

      for (const plot of district.plots) {
        const { x, z, side, key } = plot;
        if (frame.hidden.has(key)) continue;
        const look = lookInFrame(plot, frame);
        const height = BUILDING_HEIGHT * Math.max(0.05, frame.growth.get(key) ?? 1);
        const body: readonly [number, number, number] = [side, height, side];
        if (look === 'empty') place('empty', x, 0.03, z, [side, 1, side], plot);
        else place(look, x, height / 2, z, body, plot);
        if (look === 'lit') place('litRoof', x, height + 0.2, z, [side, 0.4, side], plot);
        if (look === 'dark') place('darkRoof', x, height + 0.04, z, [side * 1.06, 0.08, side * 1.06], plot);
      }

      if (frame.showMarks || frame.courier?.leg === 'town') {
        const until = frame.courier?.leg === 'town' ? frame.courier.position : Infinity;
        const mark = (path: string) => {
          const plot = plotOf.get(path);
          return plot && { ...plot, size: Math.min(1.4, Math.max(0.4, plot.side * 0.5)) };
        };
        opened.forEach((path, index) => {
          const at = mark(path);
          if (at && index <= until) place('opened', at.x, BUILDING_HEIGHT + 0.62, at.z, [at.size, 1, at.size]);
        });
        for (const path of skipped) {
          const at = mark(path);
          if (!at) continue;
          place('skippedA', at.x, BUILDING_HEIGHT + 0.62, at.z, [at.size, 1, at.size]);
          place('skippedB', at.x, BUILDING_HEIGHT + 0.62, at.z, [-at.size, 1, at.size]);
        }
      }

      for (const post of district.posts) {
        if (post.version > frame.lastPost) continue;
        const drop = frame.fallingPost?.version === post.version ? (1 - frame.fallingPost.progress) * 5 : 0;
        place(post.isBroken ? 'broken' : 'posts', post.x - 0.75, 0.55 + drop, post.z, [1, 0.9, 1], post.version, post.isBroken ? 0.9 : 0);
        if (post.hasCheckpoint) {
          place('pavilions', post.x + 0.75, 0.5 + drop, post.z, [0.7, 0.7, 0.7], post.version);
          place('pavilionRoofs', post.x + 0.75, 1.1 + drop, post.z, [0.9, 0.5, 0.9], post.version);
        }
      }

      for (const path of frame.crane.slice(0, MAX_CRANES)) {
        const plot = plotOf.get(path);
        if (!plot) continue;
        const edge = plot.x + plot.side / 2 + 0.3;
        place('masts', edge, 1.8, plot.z, [0.25, 3.6, 0.25]);
        place('arms', edge - plot.side / 3, 3.6, plot.z, [Math.max(1.5, plot.side), 0.2, 0.2]);
      }

      for (const [layer, mesh] of layers.current) {
        mesh.count = counts.get(layer) ?? 0;
        mesh.instanceMatrix.needsUpdate = true;
        // Three.js caches this for clicks, so it must forget the old positions.
        mesh.boundingSphere = null;
      }
      placeCourier(courier.current, frame, district, plotOf);
      if (barge.current) {
        barge.current.visible = frame.barge !== null;
        barge.current.position.set(district.centerX - 12 + (frame.barge?.progress ?? 0) * 24, 0.2, 2.4);
      }
    },
    [district, opened, skipped, plotOf],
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
      {layer('lit', geometry.box, material.lit, buildings, pickFile)}
      {layer('litRoof', geometry.roof, material.litRoof, buildings, pickFile)}
      {layer('dark', geometry.box, material.dark, buildings, pickFile)}
      {layer('darkRoof', geometry.box, material.darkRoof, buildings, pickFile)}
      {layer('unfinished', geometry.box, material.unfinished, buildings, pickFile)}
      {layer('scaffold', geometry.box, material.scaffold, buildings, pickFile)}
      {layer('empty', geometry.frame, material.empty, buildings, pickFile)}
      {layer('opened', geometry.dot, material.query, buildings)}
      {layer('skippedA', geometry.cross, material.empty, buildings)}
      {layer('skippedB', geometry.cross, material.empty, buildings)}
      {layer('posts', geometry.post, material.post, posts, pickVersion)}
      {layer('broken', geometry.post, material.broken, posts, pickVersion)}
      {layer('pavilions', geometry.box, material.pavilion, posts, pickVersion)}
      {layer('pavilionRoofs', geometry.roof, material.pavilion, posts, pickVersion)}
      {layer('masts', geometry.box, material.steel, MAX_CRANES)}
      {layer('arms', geometry.box, material.steel, MAX_CRANES)}

      <mesh geometry={geometry.box} material={material.wood} position={[district.centerX, 0, district.pierLength / 2 + 0.8]} scale={[2.6, 0.14, district.pierLength + 1.2]} />
      {lamp && <mesh geometry={geometry.ball} material={material.lamp} position={[lamp.x, 1.2, lamp.z]} />}
      {selected && (
        <mesh geometry={geometry.frame} material={material.selected} position={[selected.x, 0.06, selected.z]} scale={[selected.side + 0.4, 1, selected.side + 0.4]} />
      )}
      <group ref={courier} visible={false}>
        <mesh geometry={geometry.person} material={material.query} position={[0, 0.7, 0]} scale={1.3} />
      </group>
      <mesh ref={barge} visible={false} geometry={geometry.box} material={material.wood} scale={[4, 0.6, 1.8]} />
      {showLabel && <DistrictLabel text={district.label} x={district.centerX} z={district.pierLength + 2.6} />}
    </group>
  );
}

function DistrictLabel({ text, x, z }: { text: string; x: number; z: number }) {
  const texture = useMemo(() => labelTexture(text), [text]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <sprite position={[x, 0.8, z]} scale={[16, 2, 1]}>
      <spriteMaterial map={texture} depthTest={false} />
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
  if (frame.notLitYet.has(plot.key)) return 'dark';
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
    group.position.set(district.centerX, 0, from + (to - from) * courier.progress);
    return;
  }
  const index = Math.floor(courier.position);
  const here = plotOf.get(courier.stops[index] ?? '');
  const next = plotOf.get(courier.stops[index + 1] ?? '') ?? here;
  if (!here || !next) return;
  const share = courier.position - index;
  group.position.set(here.x + (next.x - here.x) * share, BUILDING_HEIGHT + 0.3, here.z + (next.z - here.z) * share);
}
