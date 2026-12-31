import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, LatheGeometry,
  MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, RepeatWrapping, RingGeometry, Shape, SphereGeometry, SRGBColorSpace, Vector2,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Shapes and surfaces, all built in code. Colours match the CSS variables in styles.css.

export const COLORS = {
  water: '#c9e5e3',
  wave: '#6fb0b1',
  land: '#d3e1c1',
  stone: '#e4dfe6',
  wood: '#dcb893',
  steel: '#a9aecb',
  paper: '#fffdf9',
  text: '#2b2d4a',
  active: '#ffd773',
  glow: '#fff6c4',
  removed: '#bcc1d0',
  'removed-dark': '#9aa1b6',
  shutter: '#7d849e',
  orphan: '#f0936c',
  query: '#11635c',
  danger: '#9f2e4a',
  'cost-log': '#8d79cf',
} as const;

/** Wall and roof for each paint. See paint.ts. */
export const PAINTS = [
  ['#ffd773', '#e79079'],
  ['#fdc79b', '#d9808f'],
  ['#f8b8a8', '#d18970'],
  ['#ffe9ad', '#e79079'],
] as const;

function paint(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context) draw(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Two windows and a door. The wall behind them shows through. */
function front(isLit: boolean): CanvasTexture {
  return paint(96, 96, (context) => {
    context.lineWidth = 4;
    context.strokeStyle = COLORS.text;
    for (const x of [13, 61]) {
      context.fillStyle = isLit ? COLORS.glow : COLORS.shutter;
      context.fillRect(x, 16, 22, 28);
      context.strokeRect(x, 16, 22, 28);
      if (isLit) continue;
      context.beginPath();
      context.moveTo(x - 3, 47);
      context.lineTo(x + 25, 13);
      context.stroke();
    }
    context.fillStyle = isLit ? COLORS.wood : COLORS['removed-dark'];
    context.fillRect(37, 52, 22, 46);
    context.strokeRect(37, 52, 22, 46);
  });
}

function stripes(): CanvasTexture {
  return paint(64, 64, (context) => {
    context.fillStyle = COLORS.paper;
    context.fillRect(0, 0, 64, 64);
    context.strokeStyle = COLORS.orphan;
    context.lineWidth = 11;
    for (let x = -64; x < 128; x += 32) {
      context.beginPath();
      context.moveTo(x, 72);
      context.lineTo(x + 80, -8);
      context.stroke();
    }
  });
}

function planks(): CanvasTexture {
  const texture = paint(64, 64, (context) => {
    context.fillStyle = COLORS.wood;
    context.fillRect(0, 0, 64, 64);
    context.fillStyle = '#c59d76';
    context.fillRect(0, 0, 64, 5);
  });
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  return texture;
}

/** The front and back triangles under a roof. One unit wide, high and deep, standing on y = 0. */
function gable(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([-0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5, 0, 1, -0.5], 3));
  geometry.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3));
  return geometry;
}

/** Two slopes that reach a little past the walls. */
function pitchedRoof(): BufferGeometry {
  const outline = new Shape([
    new Vector2(-0.56, -0.14), new Vector2(0, 1.06), new Vector2(0.56, -0.14),
    new Vector2(0.56, -0.02), new Vector2(0, 1.2), new Vector2(-0.56, -0.02),
  ]);
  return new ExtrudeGeometry(outline, { depth: 1.05, bevelEnabled: false }).translate(0, 0, -0.525);
}

/** The timber frame of a building that is not finished. */
function timberFrame(): BufferGeometry {
  const thick = 0.045;
  const beams: BufferGeometry[] = [];
  for (const a of [-0.5, 0.5]) {
    for (const b of [-0.5, 0.5]) {
      beams.push(new BoxGeometry(thick, 1, thick).translate(a, 0, b));
      beams.push(new BoxGeometry(1, thick, thick).translate(0, a, b));
      beams.push(new BoxGeometry(thick, thick, 1).translate(a, b, 0));
    }
  }
  return mergeGeometries(beams);
}

/** Marks a file that the query opened. The tip is at y = 0. */
function pin(): BufferGeometry {
  return mergeGeometries([new ConeGeometry(0.2, 0.62, 12).rotateX(Math.PI).translate(0, 0.31, 0), new SphereGeometry(0.3, 14, 10).translate(0, 0.72, 0)]);
}

function pawn(): BufferGeometry {
  const side = [[0, 0], [0.44, 0], [0.4, 0.14], [0.24, 0.42], [0.15, 0.78], [0.2, 0.84], [0, 0.86]].map(([x = 0, y = 0]) => new Vector2(x, y));
  return mergeGeometries([new LatheGeometry(side, 16), new SphereGeometry(0.25, 14, 10).translate(0, 1.05, 0)]);
}

function hull(): BufferGeometry {
  const deck = new Shape();
  deck.moveTo(-2, -0.9);
  deck.lineTo(1.3, -0.9);
  deck.quadraticCurveTo(2.5, -0.5, 2.7, 0);
  deck.quadraticCurveTo(2.5, 0.5, 1.3, 0.9);
  deck.lineTo(-2, 0.9);
  deck.closePath();
  return new ExtrudeGeometry(deck, { depth: 0.55, bevelEnabled: false }).rotateX(-Math.PI / 2);
}

/** A short wave: a flat ribbon with one bend. */
function ripple(): BufferGeometry {
  const points = 14;
  const position: number[] = [];
  const index: number[] = [];
  for (let step = 0; step <= points; step++) {
    const x = step / points - 0.5;
    const z = Math.sin(step / points * Math.PI * 2) * 0.09;
    const half = 0.026 * Math.sin(Math.PI * (0.08 + 0.84 * (step / points)));
    position.push(x, 0, z - half, x, 0, z + half);
    if (step < points) index.push(step * 2, step * 2 + 1, step * 2 + 2, step * 2 + 1, step * 2 + 3, step * 2 + 2);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

export function makeKit() {
  return {
    paints: PAINTS.map(([wall, roof]) => ({ wall: new Color(wall), roof: new Color(roof) })),
    geometry: {
      box: new BoxGeometry(1, 1, 1),
      gable: gable(),
      roof: pitchedRoof(),
      front: new PlaneGeometry(1, 1),
      timber: timberFrame(),
      // A flat square outline: a ring with four sides, turned to line up with the plot.
      outline: new RingGeometry(0.62, 0.7, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2),
      hat: new ConeGeometry(0.74, 1, 4, 1).rotateY(Math.PI / 4),
      cross: mergeGeometries([new BoxGeometry(1.1, 0.06, 0.2).rotateY(Math.PI / 4), new BoxGeometry(1.1, 0.06, 0.2).rotateY(-Math.PI / 4)]),
      post: new CylinderGeometry(0.1, 0.12, 1, 8),
      ball: new SphereGeometry(0.34, 16, 12),
      pin: pin(),
      pawn: pawn(),
      hull: hull(),
      ripple: ripple(),
    } satisfies Record<string, BufferGeometry>,
    material: {
      /** Tinted per building. */
      wall: new MeshLambertMaterial(),
      roof: new MeshLambertMaterial(),
      litFront: new MeshBasicMaterial({ map: front(true), alphaTest: 0.5 }),
      shutFront: new MeshBasicMaterial({ map: front(false), alphaTest: 0.5 }),
      shut: new MeshLambertMaterial({ color: COLORS.removed }),
      shutRoof: new MeshLambertMaterial({ color: COLORS['removed-dark'] }),
      timber: new MeshLambertMaterial({ color: '#8f7a72' }),
      orphan: new MeshLambertMaterial({ map: stripes() }),
      steel: new MeshLambertMaterial({ color: '#7f85a8' }),
      outline: new MeshBasicMaterial({ color: '#8fa57b' }),
      ink: new MeshBasicMaterial({ color: COLORS.text }),
      /** Drawn over everything, so neighbours cannot hide it. */
      selected: new MeshBasicMaterial({ color: COLORS.text, depthTest: false, transparent: true }),
      skipped: new MeshBasicMaterial({ color: COLORS.shutter }),
      query: new MeshLambertMaterial({ color: COLORS.query, emissive: COLORS.query, emissiveIntensity: 0.35 }),
      deck: new MeshLambertMaterial({ map: planks() }),
      post: new MeshLambertMaterial({ color: '#a47d5c' }),
      broken: new MeshLambertMaterial({ color: COLORS.danger }),
      paper: new MeshLambertMaterial({ color: COLORS.paper }),
      log: new MeshLambertMaterial({ color: COLORS['cost-log'] }),
      lamp: new MeshBasicMaterial({ color: COLORS.active }),
      halo: new MeshBasicMaterial({ color: COLORS.glow, transparent: true, opacity: 0.55 }),
      wood: new MeshLambertMaterial({ color: COLORS.wood }),
      water: new MeshLambertMaterial({ color: COLORS.water }),
      ripple: new MeshBasicMaterial({ color: COLORS.wave, transparent: true, opacity: 0.6 }),
      land: new MeshLambertMaterial({ color: COLORS.land }),
      stone: new MeshLambertMaterial({ color: COLORS.stone }),
    },
  };
}

export type Kit = ReturnType<typeof makeKit>;

/** A paper sign with the name of a table. */
export function labelTexture(text: string): { texture: CanvasTexture; ratio: number } {
  const font = "700 44px Superclarendon, 'Bookman Old Style', Georgia, 'Noto Serif', serif";
  const probe = document.createElement('canvas').getContext('2d');
  if (probe) probe.font = font;
  const width = Math.ceil((probe?.measureText(text).width ?? 400) + 64);
  const height = 84;
  const texture = paint(width, height, (context) => {
    context.font = font;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = COLORS.paper;
    context.strokeStyle = COLORS.text;
    context.lineWidth = 4;
    context.beginPath();
    context.roundRect(3, 3, width - 6, height - 6, 16);
    context.fill();
    context.stroke();
    context.fillStyle = COLORS.text;
    context.fillText(text, width / 2, height / 2 + 2);
  });
  return { texture, ratio: width / height };
}
