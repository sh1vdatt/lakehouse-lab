# Lakehouse Lab

## Master purpose
A free, open-source web app that shows how a Delta Lake table really works by letting people break it and fix it.
The user changes the table and sees three things react together: the FILES, the TRANSACTION LOG, and the QUERY COST.
Core idea: every fix costs something else.

If a feature does not help someone understand a trade-off, do not build it.

## Who it is for
- **Learn mode:** students and interview prep. Short guided scenes.
- **Advisor mode:** working engineers. Enter table size, write pattern and query pattern; get OPTIMIZE and VACUUM advice with reasons.
Both modes use the same engine.

## Read first
`docs/SPEC.md` holds the scenes, the Delta rules and the roadmap. Read it before planning any feature.
`docs/BUILD_PROMPT.md` is the build plan. Read it at the start of each stage.

## Stack
- React, TypeScript (strict), Vite, Vitest
- Three.js with React Three Fiber for the 3D town, loaded only when it opens. Playwright for browser tests.
- Runs fully in the browser. No backend, login, database, paid service or tracking.
- Hosted as a static site.
- Imported Delta logs are read in the browser and never leave it. No live platform connections.

## Architecture
- `src/engine/`: pure TypeScript simulation. No React, DOM, network, `Date.now()` or `Math.random()`. Time and random seed are passed in, so every run can be replayed.
- `src/scenes/`: guided scenes, as data plus engine calls.
- `src/ui/`: React components. They display engine state and never contain Delta rules.
- `src/city/`: the 3D town. Driven only by engine state and events. Never contains Delta rules. Every scene must also work without it.
- `src/import/`: turns a real `_delta_log` into engine state. No network.
- `tests/`: engine, layout and import tests. `e2e/`: browser tests.

One entry point: `apply(state, action) -> { state, events }`.

## Accuracy rules
1. Never guess Delta behaviour. Check the Delta protocol or official docs and put the link in a code comment. If you can't confirm it, mark it `[VERIFY]` and tell me.
2. Every Delta rule needs a test before any UI uses it.
3. Timings and costs are simulated. Label them "simulated" wherever they appear.
4. Fabric, Databricks and open-source Delta can differ. Say which one a claim applies to.

## How we work
- I'm a data engineer, strong in SQL, Power BI and Fabric, and less so in frontend. You are the architect: recommend one option, explain it in a sentence or two, then build.
- One stage of `docs/BUILD_PROMPT.md` at a time, in one continuing session. Restate the stage, show a short plan, and wait for my OK before coding. Stop at the end of each stage.
- Ask one question at a time.
- Make small, targeted edits. Show me raw errors, and don't loop on retries.
- Before saying "done", run `npm run lint`, `npm test` and `npm run build`.
- End with: what changed, what you did not verify, the next step.
- Update `docs/STATUS.md` and `docs/ACCURACY.md` at the end of each stage.
- After each engine feature, explain it to me and ask me two interview-style questions about it. I must be able to defend this project myself.

## Never
- Commit or push unless I ask.
- Add secrets, or any code, data or names from my employer or its clients. All sample data is made up.
- Add a dependency without asking.
- Copy another project's code, text or artwork.
