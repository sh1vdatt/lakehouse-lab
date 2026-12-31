import { Boat, Courier, Crane, Cut, Frame, House, Orphan, Post, Ripples, Shed, Shut } from './parts';

// One small picture per scene. Each shows what goes wrong or what the fix does.

const GROUND = 104;

function Quay({ from = 0, to = 240 }: { from?: number; to?: number }) {
  return <Cut d={`M${from - 6} ${GROUND}H${to + 6}v7H${from - 6}z`} fill="var(--stone)" />;
}

/** A warehouse cut open: floors are row groups, rooms are columns, the cellar is the footer. */
function Parquet() {
  const isRead = (floor: number, room: number) => floor === 1 && room !== 2;
  return (
    <>
      <path d={`M-6 ${GROUND}H246V140H-6z`} fill="var(--land)" />
      <path className="ink" d={`M-6 ${GROUND}H246`} />
      <Cut d="M68 120V42L120 14L172 42V120z" fill="var(--active-cream)" />
      {[0, 1, 2].map((floor) =>
        [0, 1, 2].map((room) => (
          <Cut key={`${floor}-${room}`} thin d={`M${74 + room * 32} ${46 + floor * 19}h28v15h-28z`} fill={isRead(floor, room) ? 'var(--active)' : 'var(--shutter)'} />
        )),
      )}
      <Cut thin d="M74 106h92v10h-92z" fill="var(--query-soft)" />
      <Cut d="M62 43L120 11L178 43V49L120 18L62 49z" fill="var(--roof-coral)" />
      <Courier x={196} y={GROUND} />
    </>
  );
}

function FirstWrite() {
  return (
    <>
      <Quay />
      <House x={22} y={GROUND} w={42} h={40} />
      <Frame x={84} y={GROUND} w={36} h={34} />
      <Frame x={132} y={GROUND} w={36} h={34} />
      <Frame x={180} y={GROUND} w={36} h={34} />
      <g transform="rotate(-7 150 30)">
        <Cut d="M136 12h22l8 8v26h-30z" fill="var(--paper)" />
        <path className="ink thin" d="M142 24h12M142 31h18M142 38h15" />
      </g>
      <path className="ink thin" d="M126 14v14M174 18v14M120 20v8M180 24v8" />
      <Ripples at={[[30, 124, 40], [110, 121, 32], [176, 126, 44]]} />
    </>
  );
}

function SmallFiles() {
  return (
    <>
      <Quay />
      <House x={12} y={GROUND} w={38} h={42} />
      <House x={50} y={GROUND} w={38} h={42} />
      {[74, 89, GROUND].map((y, row) =>
        [0, 1, 2, 3, 4, 5, 6].map((column) => (
          <Shed key={`${y}-${column}`} x={108 + column * 17 + row * 2} y={y} w={15} paint={(column * 3 + row) % 4} />
        )),
      )}
      <path className="ink dotted" d="M112 48q8.500 -20 17 0q8.500 -20 17 0q8.500 -20 17 0q8.500 -20 17 0q8.500 -20 17 0q8.500 -20 17 0" />
      <Courier x={224} y={56} size={0.8} />
      <Ripples at={[[20, 122, 44], [98, 126, 36], [168, 121, 48]]} />
    </>
  );
}

function Optimize() {
  return (
    <>
      <Quay />
      <Cut d={`M76 ${GROUND}V60H152V${GROUND}z`} fill="var(--active)" />
      {[86, 107, 128].map((x) => (
        <Cut key={x} thin d={`M${x} 68h11v13h-11z`} fill="var(--glow)" />
      ))}
      <Cut thin d={`M104 ${GROUND}v-16h20v16z`} fill="var(--wood)" />
      <Crane x={36} y={GROUND} h={86} reach={78} drop={6}>
        <Cut d="M70 48L114 27L158 48V54H70z" fill="var(--roof-coral)" />
      </Crane>
      {[168, 190, 212].map((x) => (
        <Shut key={x} x={x} y={GROUND} w={16} h={14} />
      ))}
      {[178, 201].map((x) => (
        <Shut key={x} x={x} y={GROUND - 18} w={16} h={13} />
      ))}
      <Ripples at={[[18, 124, 40], [102, 121, 40], [180, 126, 40]]} />
    </>
  );
}

function Vacuum() {
  return (
    <>
      <Quay to={128} />
      <House x={12} y={GROUND} w={42} h={40} />
      {[66, 88, 110].map((x) => (
        <path key={x} className="ink dashed" d={`M${x} ${GROUND - 1}v-13h16v13`} />
      ))}
      <Shut x={156} y={100} w={18} h={16} />
      <Shut x={178} y={100} w={18} h={19} />
      <Shut x={200} y={100} w={16} h={14} />
      <Cut d="M144 100H232Q230 114 220 116H156Q146 114 144 100z" fill="var(--wood)" />
      <Ripples at={[[14, 124, 40], [84, 122, 36], [136, 126, 30], [196, 125, 40]]} />
    </>
  );
}

function Crash() {
  return (
    <>
      <Quay />
      <House x={24} y={GROUND} w={44} h={40} paint={1} />
      <Orphan x={126} y={GROUND} w={62} h={38} />
      <Cut d="M118 38a13 13 0 0 1 14 -15a18 18 0 0 1 34 -4a14 14 0 0 1 24 10a11 11 0 0 1 -4 21H128a10 10 0 0 1 -10 -12z" fill="var(--removed)" />
      <Cut thin d="M158 44l-13 17h9l-6 14l17 -20h-9l8 -11z" fill="var(--active)" />
      <Ripples at={[[20, 123, 44], [104, 126, 36], [176, 122, 42]]} />
    </>
  );
}

function Collide() {
  return (
    <>
      <path d="M-6 92H246V140H-6z" fill="var(--water)" />
      <Post x={120} y={104} h={40} />
      <path className="ink thin" d="M112 40l-6 -8M120 37v-10M128 40l6 -8" />
      <Boat x={78} y={98} />
      <Boat x={163} y={98} flip color="var(--roof-rose)" />
      <Ripples at={[[14, 104, 34], [62, 116, 44], [134, 118, 44], [196, 106, 34], [100, 128, 40]]} />
    </>
  );
}

function ZOrder() {
  const heights = [14, 20, 26, 32, 38, 44] as const;
  return (
    <>
      <Quay />
      {heights.map((h, index) => (
        <House key={h} x={14 + index * 36} y={GROUND} w={30} h={h} paint={index < 2 ? 3 : index < 4 ? 0 : 1} />
      ))}
      <Courier x={137} y={57} size={0.85} />
      <path className="ink thin" d="M25 59l8 8M33 59l-8 8M61 53l8 8M69 53l-8 8M97 47l8 8M105 47l-8 8M169 35l8 8M177 35l-8 8M205 29l8 8M213 29l-8 8" />
      <Ripples at={[[24, 124, 40], [96, 121, 44], [178, 125, 40]]} />
    </>
  );
}

function DeleteRow() {
  return (
    <>
      <Quay />
      <Cut d={`M56 ${GROUND}V42L120 14L184 42V${GROUND}z`} fill="var(--active)" />
      {[0, 1, 2].map((floor) =>
        [0, 1, 2, 3, 4].map((column) => {
          const x = 65 + column * 23;
          const y = 48 + floor * 18;
          const isGone = floor === 1 && column === 3;
          return (
            <g key={`${floor}-${column}`}>
              <Cut thin d={`M${x} ${y}h15v11h-15z`} fill={isGone ? 'var(--shutter)' : 'var(--glow)'} />
              {isGone && <path className="ink" d={`M${x - 3} ${y - 2}l21 15M${x + 18} ${y - 2}l-21 15`} />}
            </g>
          );
        }),
      )}
      <Cut d="M49 43L120 11L191 43V49L120 18L49 49z" fill="var(--roof-rose)" />
      <Courier x={212} y={GROUND} />
      <Ripples at={[[18, 124, 40], [100, 122, 44], [180, 126, 40]]} />
    </>
  );
}

const PICTURES = [Parquet, FirstWrite, SmallFiles, Optimize, Vacuum, Crash, Collide, ZOrder, DeleteRow] as const;

export function SceneArt({ number }: { number: number }) {
  const Picture = PICTURES[number - 1];
  if (!Picture) return null;
  return (
    <svg className="art scene-art" viewBox="0 0 240 132" aria-hidden="true">
      <Picture />
    </svg>
  );
}
