# Lakehouse Lab

A free web app that shows how a Delta Lake table really works by letting you break it and fix it.
Change the table and watch three things react together: the files, the transaction log and the query cost.
Every fix costs something else.

It runs entirely in your browser. There is no backend, no login and no tracking. All timings and costs are simulated.

> Status: early setup. See [docs/STATUS.md](docs/STATUS.md) for progress and [docs/SPEC.md](docs/SPEC.md) for the plan.

## Run it locally

Requires Node 24 (see `.nvmrc`).

```sh
npm install       # install dependencies
npm run dev       # start the dev server at http://localhost:5173/lakehouse-lab/
npm test          # run the tests once
npm run lint      # check code style and common mistakes
npm run build     # type-check and build the static site into dist/
npm run preview   # serve the built site locally
```

## Project layout

- `src/engine/` – pure TypeScript simulation of a Delta table (no React, no DOM)
- `src/scenes/` – guided scenes, as data plus engine calls
- `src/ui/` – React components that display engine state
- `tests/` – engine tests (Vitest)

## Deployment

Pushing to `main` runs `.github/workflows/deploy.yml`, which lints, tests, builds and publishes to GitHub Pages.
