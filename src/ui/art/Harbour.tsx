import { Boat, Courier, Crane, Crate, Cut, House, Post, Ripples, Shed, Shut } from './parts';

const QUAY = 196;

// Placed by hand. A strict grid would look like a spreadsheet, not like a town.
const BACK_SHEDS = [402, 424, 447, 468, 491, 513, 534, 557, 579, 600, 623, 645] as const;
const MIDDLE_SHEDS = [391, 413, 435, 458, 480, 501, 524, 546, 568, 591, 612, 634, 656] as const;
const FRONT_SHEDS = [380, 402, 425, 446, 469, 491, 513, 535, 558, 580, 602, 624, 647, 669] as const;
const POSTS = [1004, 1041, 1080, 1117, 1155, 1192, 1231] as const;

function Buildings() {
  return (
    <>
      {[0, 1, 2, 3].map((bay) => (
        <House key={bay} x={62 + bay * 62} y={QUAY} w={62} h={66} paint={0} />
      ))}
      {BACK_SHEDS.map((x, index) => (
        <Shed key={x} x={x} y={QUAY - 30} paint={(index * 3) % 4} />
      ))}
      {MIDDLE_SHEDS.map((x, index) => (
        <Shed key={x} x={x} y={QUAY - 15} paint={(index * 7 + 1) % 4} />
      ))}
      {FRONT_SHEDS.map((x, index) => (
        <Shed key={x} x={x} y={QUAY} paint={(index * 5 + 2) % 4} />
      ))}
      <Shut x={832} y={QUAY} w={62} h={58} />
      <Shut x={903} y={QUAY} w={46} h={44} />
    </>
  );
}

/** The home page picture. It names the parts of the town, so the lab needs no introduction. */
export function Harbour() {
  return (
    <svg className="art harbour" viewBox="0 0 1280 460" preserveAspectRatio="xMinYMax slice" role="img" aria-label="A harbour town. One big warehouse next to many small sheds that hold the same rows, two grey boarded-up buildings, and a pier with a post for every commit.">
      {/* Only on wide screens: elsewhere the text is here. */}
      <g className="sky">
        <circle cx="1146" cy="6" r="52" fill="var(--glow)" />
        <path d="M948 -34q4 -17 24 -15q9 -17 31 -11q17 4 19 17q19 -3 24 9zM1168 56q3 -14 21 -13q10 -15 29 -8q12 4 14 13q15 -3 21 8z" fill="var(--paper)" />
        <path className="ink thin" d="M948 -34q4 -17 24 -15q9 -17 31 -11q17 4 19 17q19 -3 24 9M932 -34h130M1168 56q3 -14 21 -13q10 -15 29 -8q12 4 14 13q15 -3 21 8M1154 56h110" />
        <path className="ink thin" d="M986 46q7 -8 13 0q6 -8 13 0M1030 24q6 -7 11 0q5 -7 11 0M1012 76q5 -6 9 0q4 -6 9 0" />
      </g>

      <g transform="translate(0 170)">
        <path d="M0 160Q120 118 262 146T520 128Q640 92 780 134T1040 92Q1160 62 1280 118V200H0z" fill="var(--hill)" />
        <path d="M0 178Q160 150 330 170T700 158T1010 168T1280 158V200H0z" fill="var(--land)" />

        <rect y={QUAY + 7} width="1280" height="100" fill="var(--water)" />
        <g transform={`translate(0 ${QUAY * 1.72 + 14}) scale(1 -.72)`} opacity=".2" className="reflection">
          <Buildings />
        </g>
        <Ripples
          at={[
            [34, 232, 40], [120, 250, 56], [232, 226, 36], [300, 268, 48], [402, 238, 44], [470, 270, 60], [560, 228, 40], [640, 254, 52],
            [742, 236, 44], [812, 268, 56], [880, 228, 38], [956, 252, 40], [1020, 276, 52], [1110, 258, 40], [1200, 274, 48], [66, 276, 44],
          ]}
        />
        <Cut d={`M-10 ${QUAY}H972V${QUAY + 9}H-10z`} fill="var(--stone)" />

        <Buildings />
        <Crane x={748} y={QUAY} h={150} reach={-62} drop={56}>
          <Crate x={678} y={QUAY - 74} size={16} />
        </Crane>
        <Crate x={704} y={QUAY} size={15} />
        <Crate x={721} y={QUAY} size={12} />
        <Crate x={707} y={QUAY - 15} size={12} />

        {[990, 1068, 1146, 1224].map((x) => (
          <Cut key={x} thin d={`M${x} ${QUAY + 8}v34h6v-34z`} fill="var(--wood)" />
        ))}
        {POSTS.map((x) => (
          <Post key={x} x={x} y={QUAY + 1} />
        ))}
        <Cut d={`M966 ${QUAY}H1290V${QUAY + 9}H966z`} fill="var(--wood)" />
        <circle cx={1231} cy={QUAY - 28} r="13" fill="var(--glow)" />
        <Cut thin d={`M1225.500 ${QUAY - 28}a5.500 5.500 0 1 0 11 0a5.500 5.500 0 1 0 -11 0z`} fill="var(--active)" />
        <Courier x={1137} y={QUAY} />
        <g className="bob">
          <Boat x={356} y={264} />
        </g>

        <g className="note-lines">
          <path d="M186 74q-3 14 -2 22" />
          <path d="M480 110q-6 12 -5 24" />
          <path d="M890 104q-4 12 -3 26" />
          <path d="M1036 118q8 14 8 48" />
          <path d="M1139 146q-3 10 -2 22" />
        </g>
        <g className="notes">
          <text x="186" y="64">one big file</text>
          <Note x={480} y={101} lines={['the same rows,', 'in small files']} />
          <Note x={890} y={94} lines={['out of use,', 'still in storage']} />
          <Note x={1034} y={108} lines={['the log: one', 'post per commit']} />
          <text x="1140" y="136">a query</text>
        </g>
      </g>
    </svg>
  );
}

/** Two lines. The second one stays on `y` when small screens use bigger letters. */
function Note({ x, y, lines: [first, second] }: { x: number; y: number; lines: readonly [string, string] }) {
  return (
    <text y={y}>
      <tspan x={x} dy="-1.15em">
        {first}
      </tspan>
      <tspan x={x} dy="1.15em">
        {second}
      </tspan>
    </text>
  );
}
