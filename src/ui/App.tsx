import { useEffect, useRef } from 'react';
import { CHALLENGES } from '../scenes/challenges';
import { findScene, SCENES } from '../scenes/scenes';
import { ACCURACY } from './accuracy';
import { Harbour } from './art/Harbour';
import { Mark } from './art/Mark';
import { SceneArt } from './art/SceneArt';
import { AdvisorPage } from './AdvisorPage';
import { useRoute } from './hooks';
import { ImportPage } from './ImportPage';
import { ChallengePage, ChallengesPage, PlayPage } from './PlayPage';
import { ScenePage } from './ScenePage';
import './styles.css';

const LINKS = [
  { href: '#/', text: 'Scenes' },
  { href: '#/play', text: 'Free play' },
  { href: '#/challenges', text: 'Challenges' },
  { href: '#/open', text: 'Your table' },
  { href: '#/advisor', text: 'Advisor' },
] as const;

export function App() {
  const route = useRoute();
  const { title, page } = findPage(route);
  const lastRoute = useRef(route);

  useEffect(() => {
    document.title = title === null ? 'Lakehouse Lab' : `${title} | Lakehouse Lab`;
    if (lastRoute.current === route) return;
    lastRoute.current = route;
    window.scrollTo(0, 0);
    document.getElementById('content')?.focus({ preventScroll: true });
  }, [route, title]);

  const isHome = title === null;
  const section = route === '' || route.startsWith('scene') ? '#/' : route.startsWith('challenge') ? '#/challenges' : `#/${route}`;
  return (
    <>
      <header className={isHome ? 'top home' : 'top'}>
        <a className="brand" href="#/">
          <Mark />
          Lakehouse Lab
        </a>
        <nav aria-label="Main">
          {LINKS.map(({ href, text }) => (
            <a key={href} href={href} aria-current={href === section ? 'page' : undefined}>
              {text}
            </a>
          ))}
        </nav>
      </header>
      <div id="content" tabIndex={-1} key={route}>
        {page}
      </div>
      <footer>
        <a href="#/accuracy">How accurate is this?</a>
        <a href={`${import.meta.env.BASE_URL}licences.txt`}>Licences</a>
        <span>All data and times are simulated.</span>
        <span>Independent project. Not affiliated with or endorsed by the Delta Lake project, Microsoft or Databricks.</span>
      </footer>
    </>
  );
}

function findPage(route: string): { title: string | null; page: React.ReactNode } {
  const [name, id] = route.split('/');
  if (name === 'scene') {
    const scene = findScene(Number(id));
    if (scene) return { title: scene.title, page: <ScenePage scene={scene} /> };
  }
  if (name === 'challenge') {
    const challenge = CHALLENGES.find((entry) => entry.id === id);
    if (challenge) return { title: challenge.title, page: <ChallengePage challenge={challenge} /> };
  }
  if (name === 'play') return { title: 'Free play', page: <PlayPage /> };
  if (name === 'challenges') return { title: 'Challenges', page: <ChallengesPage /> };
  if (name === 'advisor') return { title: 'Advisor', page: <AdvisorPage /> };
  if (name === 'open') return { title: 'Your table', page: <ImportPage /> };
  if (name === 'accuracy') return { title: 'How accurate is this?', page: <AccuracyPage /> };
  return { title: null, page: <HomePage /> };
}

function HomePage() {
  return (
    <main>
      <section className="hero">
        <div className="hero-text">
          <h1>Break a Delta Lake table. Then fix it.</h1>
          <p className="lead">See how the files, the transaction log and the query cost react together. Every fix costs something else.</p>
          <p>
            <a className="button primary large" href="#/scene/3">
              Start with scene 3
            </a>
            <span className="note">It takes about two minutes.</span>
          </p>
        </div>
        <Harbour />
      </section>
      <section className="under-water">
        <h2>All scenes</h2>
        <ol className="scene-list">
          {SCENES.map((scene) => (
            <li key={scene.number}>
              <a href={`#/scene/${scene.number}`}>
                <SceneArt number={scene.number} />
                <strong>
                  {scene.number}. {scene.title}
                </strong>
                <span>{scene.summary}</span>
              </a>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}

function AccuracyPage() {
  return (
    <main className="page narrow prose">
      <h1>How accurate is this?</h1>
      {ACCURACY.map((section) => (
        <section key={section.title}>
          <h2>{section.title}</h2>
          <p>{section.intro}</p>
          <ul>
            {section.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
      <p>
        Found a mistake? <a href="https://github.com/sh1vdatt/lakehouse-lab/issues">Report it on GitHub</a>, with a link to the documentation if you have one.
      </p>
    </main>
  );
}
