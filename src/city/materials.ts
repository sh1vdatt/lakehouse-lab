import {
  BoxGeometry, CanvasTexture, CapsuleGeometry, ConeGeometry, CylinderGeometry, MeshBasicMaterial, MeshStandardMaterial,
  NearestFilter, RingGeometry, SphereGeometry, SRGBColorSpace,
} from 'three';
import type { BufferGeometry } from 'three';

// Shapes and surfaces, all built in code. Colours match the CSS variables in styles.css.

export const COLORS = {
  sky: '#0b1626',
  water: '#0d2b49',
  land: '#2b3f3b',
  wood: '#5d4d42',
  active: '#ffcf6b',
  removed: '#77869a',
  orphan: '#ff9a4d',
  query: '#4fd1c5',
  text: '#e8eef5',
  danger: '#ff8f8f',
} as const;

function paint(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context) draw(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function windows(wall: string, glass: string): CanvasTexture {
  const texture = paint(64, 32, (context) => {
    context.fillStyle = wall;
    context.fillRect(0, 0, 64, 32);
    context.fillStyle = glass;
    for (let x = 0; x < 4; x++) context.fillRect(x * 16 + 4, 9, 8, 14);
  });
  texture.magFilter = NearestFilter;
  return texture;
}

function stripes(): CanvasTexture {
  return paint(32, 32, (context) => {
    context.fillStyle = COLORS.orphan;
    context.fillRect(0, 0, 32, 32);
    context.strokeStyle = '#1a1208';
    context.lineWidth = 7;
    for (let x = -32; x < 64; x += 16) {
      context.beginPath();
      context.moveTo(x, 36);
      context.lineTo(x + 40, -4);
      context.stroke();
    }
  });
}

export function makeKit() {
  // A flat square frame: a ring with four sides, turned to line up with the plot.
  const frame = new RingGeometry(0.6, 0.7, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2);
  const roof = new ConeGeometry(0.74, 1, 4, 1).rotateY(Math.PI / 4);
  const box = new BoxGeometry(1, 1, 1);
  const cross = new BoxGeometry(1.2, 0.06, 0.18).rotateY(Math.PI / 4);
  const litWall = windows('#3a3f55', COLORS.active);
  return {
    geometry: {
      box,
      roof,
      frame,
      cross,
      post: new CylinderGeometry(0.09, 0.09, 1, 6),
      ball: new SphereGeometry(0.28, 12, 8),
      person: new CapsuleGeometry(0.28, 0.6, 3, 8),
      dot: new CylinderGeometry(0.5, 0.5, 0.06, 16),
    } satisfies Record<string, BufferGeometry>,
    material: {
      lit: new MeshStandardMaterial({ map: litWall, emissiveMap: windows('#000000', COLORS.active), emissive: '#ffffff', emissiveIntensity: 1.1 }),
      litRoof: new MeshStandardMaterial({ color: '#a8743a', emissive: COLORS.active, emissiveIntensity: 0.18 }),
      dark: new MeshStandardMaterial({ map: windows('#66758a', '#1b2635') }),
      darkRoof: new MeshStandardMaterial({ color: '#8795a8' }),
      unfinished: new MeshStandardMaterial({ color: '#8b98a9', wireframe: true }),
      scaffold: new MeshStandardMaterial({ map: stripes(), emissive: COLORS.orphan, emissiveIntensity: 0.12 }),
      empty: new MeshBasicMaterial({ color: COLORS.removed }),
      selected: new MeshBasicMaterial({ color: '#ffffff' }),
      query: new MeshBasicMaterial({ color: COLORS.query }),
      wood: new MeshStandardMaterial({ color: COLORS.wood }),
      post: new MeshStandardMaterial({ color: '#c9b79c' }),
      broken: new MeshStandardMaterial({ color: COLORS.danger }),
      pavilion: new MeshStandardMaterial({ color: '#d9dfe7' }),
      lamp: new MeshBasicMaterial({ color: COLORS.active }),
      steel: new MeshStandardMaterial({ color: '#c0793a' }),
    },
  };
}

export type Kit = ReturnType<typeof makeKit>;

export function labelTexture(text: string): CanvasTexture {
  return paint(512, 64, (context) => {
    context.font = '600 40px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = COLORS.text;
    context.fillText(text, 256, 34);
  });
}
