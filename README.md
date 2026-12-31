# Lakehouse Lab

A free web app that shows how a Delta Lake table really works, by letting you break it and fix it.
Change the table and watch three things react together: the files, the transaction log and the query cost.
Every fix costs something else.

**Try it: https://sh1vdatt.github.io/lakehouse-lab/**

![One table loaded once, next to the same rows loaded in 100 small files](public/preview.png)

## What is in it

- **Nine short scenes:** small files, OPTIMIZE, VACUUM, crashes and retries, write conflicts, Z-order, deletion vectors.
- **Free play and challenges:** broken tables with a goal, a limit, and a fix that looks right but is not.
- **Your own table:** open a `_delta_log` folder from open-source Delta, Fabric or Databricks. It is read in your browser and never uploaded.
- **Advisor:** OPTIMIZE and VACUUM advice for a real table, with the reason, the cost and a source for each line.

There is no backend, no login and no tracking. The 3D town is optional: the Files and Log tabs show everything without it.

## How accurate is it?

The Delta rules follow the [Delta protocol](https://github.com/delta-io/delta/blob/master/PROTOCOL.md), the public documentation and the source of open-source Delta 4.1.0. Each rule has a link in the code and a test.
We also ran the same steps on real open-source Delta 4.1.0 with Spark, and corrected the app where it was wrong. The results are saved, so `npm test` repeats that comparison.
All query times and file sizes are **simulated**: they show direction and rough size, not real speed.
The app has [a page](https://sh1vdatt.github.io/lakehouse-lab/#/accuracy) that lists what is real, simplified, invented and not confirmed yet.

**Found a wrong claim about Delta?** [Open an issue](https://github.com/sh1vdatt/lakehouse-lab/issues) that says where you saw it, what is wrong, and which platform and version you mean. A link to the documentation helps most.

## Run it locally

Requires Node 24 (see `.nvmrc`).

```sh
npm install       # install dependencies
npm run dev       # start the dev server at http://localhost:5173/lakehouse-lab/
npm test          # unit tests
npm run lint      # code style and common mistakes
npm run build     # type-check and build the static site into dist/
npm run preview   # serve the built site locally
```

Browser tests use the built site:

```sh
npx playwright install    # once: download the test browsers
npm run build && npm run e2e
```

## Project layout

- `src/engine/`: pure TypeScript simulation of a Delta table. One entry point: `apply(state, action) -> { state, events }`
- `src/scenes/`: guided scenes and challenges, as data plus engine calls
- `src/import/`: turns a real `_delta_log` into engine state
- `src/city/`: the 3D town, driven only by engine state and events
- `src/ui/`: React components
- `tests/`: unit tests (Vitest). `e2e/`: browser tests (Playwright)
- `tools/reality-check/`: runs the same steps on real open-source Delta. Needs Docker, see [run.sh](tools/reality-check/run.sh)

Pushing to `main` lints, tests, builds and publishes the site to GitHub Pages.

## Licence

[MIT](LICENSE). The packages in the built site are listed in [public/licences.txt](public/licences.txt).

Lakehouse Lab is an independent project. It is not affiliated with or endorsed by the Delta Lake project, Microsoft or Databricks. Their names are used only to say what a claim applies to.
