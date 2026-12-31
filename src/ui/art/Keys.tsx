import { Orphan, Post, Shed, Shut } from './parts';

// The town legend, drawn with the same shapes as everything else.

const PICTURES = {
  lit: <Shed x={4} y={24} w={20} />,
  shut: <Shut x={5} y={24} w={19} h={15} />,
  orphan: <Orphan x={7} y={24} w={15} h={14} />,
  deleted: <path className="ink dashed" d="M4 24V9H25V24z" />,
  post: <Post x={14} y={24} h={17} />,
  checkpoint: (
    <>
      <path d="M6 24V14h16V24z" fill="var(--paper)" />
      <path className="ink thin" d="M6 24V14h16V24z" />
      <path d="M3 14L14 5L25 14z" fill="var(--cost-log)" />
      <path className="ink thin" d="M3 14L14 5L25 14z" />
    </>
  ),
} as const;

export function Key({ name }: { name: keyof typeof PICTURES }) {
  return (
    <svg className="art key" viewBox="0 0 28 27" aria-hidden="true">
      {PICTURES[name]}
    </svg>
  );
}
