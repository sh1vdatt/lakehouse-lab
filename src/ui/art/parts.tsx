// Every drawing in the app is built from these few shapes, so they look like one hand made them.
// `x` is the left edge and `y` is the ground, unless a shape says otherwise.

/** Fill and outline sit slightly apart, like an old two-colour poster. */
export function Cut({ d, fill, thin = false }: { d: string; fill: string; thin?: boolean }) {
  return (
    <>
      <path d={d} fill={fill} transform={thin ? 'translate(.8 .7)' : 'translate(1.6 1.3)'} />
      <path d={d} className={thin ? 'ink thin' : 'ink'} />
    </>
  );
}

const box = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;

/** Warm paint means the same as in the town: this version uses the file. */
const PAINTS = [
  { wall: 'var(--active)', roof: 'var(--roof-coral)' },
  { wall: 'var(--active-peach)', roof: 'var(--roof-rose)' },
  { wall: 'var(--active-blush)', roof: 'var(--roof-brick)' },
  { wall: 'var(--active-cream)', roof: 'var(--roof-coral)' },
] as const;

function paintOf(index: number) {
  return PAINTS[index % PAINTS.length] ?? PAINTS[0];
}

/** A warehouse front with a gable, a hoist and lit windows. */
export function House({ x, y, w, h, paint = 0 }: { x: number; y: number; w: number; h: number; paint?: number }) {
  const { wall, roof } = paintOf(paint);
  const middle = x + w / 2;
  const eave = y - h;
  const rise = w * 0.42;
  const pane = w * 0.17;
  // A very low house has a door, but no room for windows above it.
  const rows = h < 28 ? 0 : Math.max(1, Math.floor((h - 18) / (pane * 1.9)));
  return (
    <>
      <Cut d={`M${x} ${y}V${eave}L${middle} ${eave - rise}L${x + w} ${eave}V${y}z`} fill={wall} />
      {Array.from({ length: rows }, (_, row) =>
        [0.2, 0.63].map((share) => <Cut key={`${row}-${share}`} thin fill="var(--glow)" d={box(x + w * share, eave + 6 + row * pane * 1.9, pane, pane * 1.2)} />),
      )}
      <Cut thin fill="var(--wood)" d={box(middle - w * 0.13, y - 14, w * 0.26, 14)} />
      <Cut thin fill="var(--glow)" d={`M${middle - pane * 0.42} ${eave - rise * 0.32}a${pane * 0.42} ${pane * 0.42} 0 1 0 ${pane * 0.84} 0a${pane * 0.42} ${pane * 0.42} 0 1 0 ${-pane * 0.84} 0z`} />
      <Cut
        fill={roof}
        d={`M${x - 4} ${eave - 1}L${middle} ${eave - rise - 5}L${x + w + 4} ${eave - 1}V${eave + 5}L${middle} ${eave - rise + 2}L${x - 4} ${eave + 5}z`}
      />
    </>
  );
}

/** One small file. */
export function Shed({ x, y, paint = 0, w = 20 }: { x: number; y: number; paint?: number; w?: number }) {
  const { wall, roof } = paintOf(paint);
  const h = w * 0.62;
  const middle = x + w / 2;
  return (
    <>
      <Cut d={`M${x} ${y}v${-h}L${middle} ${y - h - w * 0.4}L${x + w} ${y - h}v${h}z`} fill={wall} />
      <Cut thin fill="var(--glow)" d={box(middle - w * 0.13, y - h * 0.78, w * 0.26, w * 0.26)} />
      <Cut thin fill={roof} d={`M${x - 2} ${y - h}L${middle} ${y - h - w * 0.4 - 3}L${x + w + 2} ${y - h}v4L${middle} ${y - h - w * 0.4 + 1}L${x - 2} ${y - h + 4}z`} />
    </>
  );
}

/** Out of the table, but still standing: grey, a flat top and boards over the windows. */
export function Shut({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const size = Math.min(w * 0.24, h * 0.34);
  const top = y - h + h * 0.28;
  return (
    <>
      <Cut d={box(x, y - h, w, h)} fill="var(--removed)" />
      <Cut d={box(x - 3, y - h - 4, w + 6, 6)} fill="var(--removed-dark)" />
      {(w < 26 ? [0.38] : [0.17, 0.59]).map((share) => {
        const left = x + w * share;
        return (
          <g key={share}>
            <Cut thin fill="var(--shutter)" d={box(left, top, size, size)} />
            <path className="ink thin" d={`M${left - 1} ${top + size + 1}L${left + size + 1} ${top - 1}`} />
          </g>
        );
      })}
    </>
  );
}

/** Being written. No commit yet, so it is only a timber frame. */
export function Frame({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const middle = x + w / 2;
  const rise = w * 0.42;
  return (
    <>
      <path d={`M${x} ${y}V${y - h}L${middle} ${y - h - rise}L${x + w} ${y - h}V${y}z`} fill="var(--paper)" opacity=".55" />
      <path className="ink dashed" d={`M${x} ${y}V${y - h}L${middle} ${y - h - rise}L${x + w} ${y - h}V${y}M${x} ${y - h}H${x + w}M${middle} ${y}V${y - h - rise}`} />
    </>
  );
}

/** Left behind by a crash: striped, and never lit. */
export function Orphan({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <>
      <Cut d={box(x, y - h, w, h)} fill="var(--paper)" />
      {Array.from({ length: Math.ceil(w / 9) }, (_, index) => {
        const left = x + index * 9;
        return <path key={index} d={`M${left} ${y - 1}L${Math.min(x + w - 1, left + 9)} ${y - h + 1}`} stroke="var(--orphan)" strokeWidth="4" />;
      })}
      <path className="ink" d={box(x, y - h, w, h)} />
      <path className="ink thin" d={`M${x - 6} ${y}V${y - h - 9}M${x + w + 6} ${y}V${y - h - 9}M${x - 10} ${y - h * 0.5}H${x + w + 10}M${x - 10} ${y - h - 4}H${x + w + 10}`} />
    </>
  );
}

/** A crane. `x` is the mast, `reach` is where the hook hangs, `drop` is how far. */
export function Crane({ x, y, h, reach, drop, children }: { x: number; y: number; h: number; reach: number; drop: number; children?: React.ReactNode }) {
  const top = y - h;
  const side = Math.sign(reach);
  return (
    <>
      <path className="ink thin" d={`M${x} ${top - 12}L${x + reach} ${top}M${x} ${top - 12}L${x - side * 20} ${top}`} />
      <Cut d={`M${x - 4} ${y}L${x - 3} ${top - 12}h6L${x + 4} ${y}z`} fill="var(--steel)" />
      <Cut d={`M${x - side * 24} ${top - 1}H${x + reach + side * 6}v5H${x - side * 24}z`} fill="var(--steel)" />
      <Cut thin d={box(x - side * 24 - 6, top - 1, 12, 11)} fill="var(--steel-dark)" />
      <path className="ink thin" d={`M${x + reach} ${top + 4}V${top + 4 + drop}`} />
      {children}
    </>
  );
}

export function Crate({ x, y, size = 14 }: { x: number; y: number; size?: number }) {
  return (
    <>
      <Cut thin d={box(x, y - size, size, size)} fill="var(--wood)" />
      <path className="ink thin" d={`M${x} ${y - size}l${size} ${size}`} />
    </>
  );
}

/** A mooring post. One commit in the log. */
export function Post({ x, y, h = 20, cap = 'var(--wood)' }: { x: number; y: number; h?: number; cap?: string }) {
  return <Cut thin d={`M${x - 3} ${y}v${-h}q3 -4 6 0v${h}z`} fill={cap} />;
}

/** The courier who runs a query. `x` is the middle. */
export function Courier({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <Cut thin d="M-6 0Q-6 -17 0 -17Q6 -17 6 0z" fill="var(--query)" />
      <Cut thin d="M-4.5 -21a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0 -9 0z" fill="var(--active-cream)" />
      <path className="ink thin" d="M-5.5 -22.500h11M-3.500 -23q3.500 -5 7 0" />
    </g>
  );
}

/** A small boat. `x` is the middle and `y` is the waterline. */
export function Boat({ x, y, flip = false, color = 'var(--query)' }: { x: number; y: number; flip?: boolean; color?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`}>
      <Cut thin d="M2 -8V-40L24 -12z" fill="var(--paper)" />
      <Cut thin d="M-2 -10V-33L-16 -12z" fill="var(--sky)" />
      <path className="ink thin" d="M0 -8V-44" />
      <Cut d="M-24 -8H28Q24 5 14 6H-15Q-22 4 -24 -8z" fill={color} />
    </g>
  );
}

/** Short strokes on the water. */
export function Ripples({ at }: { at: readonly (readonly [x: number, y: number, width: number])[] }) {
  return (
    <path
      className="wave"
      d={at.map(([x, y, width]) => `M${x} ${y}q${width / 4} -3.500 ${width / 2} 0t${width / 2} 0`).join('')}
    />
  );
}
