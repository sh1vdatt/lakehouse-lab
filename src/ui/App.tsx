import { useEffect, useRef } from 'react';
import { findScene, SCENES } from '../scenes/scenes';
import { useRoute } from './hooks';
import { PlayPage } from './PlayPage';
import { ScenePage } from './ScenePage';
import './styles.css';

const LINKS = [
  ...SCENES.map(({ number, title }) => ({ href: `#/scene/${number}`, text: `${number}. ${title}` })),
  { href: '#/play', text: 'Free play' },
];

export function App() {
  const route = useRoute() || `scene/${SCENES[0].number}`;
  const { title, page } = findPage(route);
  const isFirst = useRef(true);

  useEffect(() => {
    document.title = `${title} | Lakehouse Lab`;
    if (isFirst.current) {
      isFirst.current = false;
      return;
    }
    window.scrollTo(0, 0);
    document.getElementById('content')?.focus();
  }, [route, title]);

  return (
    <>
      <header className="top">
        <a className="brand" href="#/">
          Lakehouse Lab
        </a>
        <nav aria-label="Main">
          {LINKS.map(({ href, text }) => (
            <a key={href} href={href} aria-current={href === `#/${route}` ? 'page' : undefined}>
              {text}
            </a>
          ))}
        </nav>
      </header>
      <div id="content" tabIndex={-1} key={route}>
        {page}
      </div>
      <footer>
        <span>All data and times are simulated.</span>
      </footer>
    </>
  );
}

function findPage(route: string): { title: string; page: React.ReactNode } {
  const [name, id] = route.split('/');
  if (name === 'play') return { title: 'Free play', page: <PlayPage /> };
  const scene = findScene(Number(id)) ?? SCENES[0];
  return { title: scene.title, page: <ScenePage scene={scene} /> };
}
