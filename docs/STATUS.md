# Status

_Last updated: 2026-12-31 (build order step 3: Files view and Log view)_

## Done

### Step 3: Files view and Log view (not committed yet)
- Every commit now starts with `commitInfo` (`timestamp`, `operation`, `operationParameters`), in `src/engine/commitInfo.ts`. Names follow open-source Delta: `CREATE TABLE` and `WRITE`. Replay ignores it.
- `src/engine/inspect.ts`: file states (active, removed, orphan), storage totals and commit summaries. The UI takes every table fact from here.
- `src/ui/`: `FilesView`, `LogView`, `Controls`, `styles.css`, and `session.ts` (fixed seed, clock, button presets).
- Both add buttons write 1,000,000 rows, as 1 file or 20, so only the file count differs.
- The clock starts at 2026-01-01 00:00 UTC and moves 1 minute per action.
- Block area follows bytes on a fixed scale, with a 52px minimum (44px was too small for the labels).
- 43 tests. Lint, tests and build pass.
- Checked in headless Chrome at 1280, 768, 375 and 320px, using the keyboard only: no sideways scrolling, no console errors.

### Step 2: engine
- `apply(state, action) -> { state, events }` in `src/engine/apply.ts`, with `createTable`, `append` and `read`. Errors come back as events and leave the state unchanged.
- `log.ts`: commit file names, commit text (one JSON action per line) and log replay, including `remove`.
- `random.ts`: seeded generator. `sampleData.ts`: the made-up `orders` table. `types.ts`: all types.
- Files on disk and the log are separate. Only a replay of the log says which files are active.
- Delta rules checked against `PROTOCOL.md` on 2026-12-31, with links in the code comments. Nothing in step 2 is marked `[VERIFY]`.
- `tests/engine.test.ts`: 27 tests. Lint, all 28 tests and the build pass.

Simplifications to remember:
- A read counts every active file in full. No data skipping, column pruning or simulated time.
- File sizes and stats are invented. The UI must label them "simulated".
- A file is identified by path alone, because deletion vectors are not modelled.

### Step 1: project setup
- Moved `SPEC.md` to `docs/SPEC.md`, where CLAUDE.md expects it (content unchanged).
- Project scaffold: React 19.3, TypeScript 6.0.3 (strict, plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`), Vite 8.4, Vitest 5.1.
- Lint: ESLint 10 with typescript-eslint (strict), react-hooks and react-refresh rules.
- Folders: `src/engine/`, `src/scenes/` (empty, kept with `.gitkeep`), `src/ui/`, `tests/`.
- Plain page: title "Lakehouse Lab" and a one-line description (`src/ui/App.tsx`).
- Smoke test `tests/setup.test.ts` proves Vitest runs TypeScript.
- Node pinned to 24: `.nvmrc` and `engines` in `package.json`.
- GitHub Pages workflow `.github/workflows/deploy.yml`: it reads `.nvmrc`, runs lint, test and build, and deploys `dist/`. Vite `base` is `/lakehouse-lab/`.
- `.gitignore` covers `node_modules`, `dist`, `.env*` and `.DS_Store` (`.DS_Store` was never tracked).
- README updated with a description and the dev commands.
- Locally on Node 24.24.0: `npm run lint`, `npm test` (1/1 passed) and `npm run build` all pass. `npm install` reported 0 vulnerabilities and no peer conflicts.

- Committed (`3e0bad3`) and pushed to `main`. Pages is enabled with Source "GitHub Actions".
- Workflow run 52903612671 passed every step: npm ci, lint, test, build, upload and deploy.
- Live at https://sh1vdatt.github.io/lakehouse-lab/ (HTTP 200, title "Lakehouse Lab", script path correct).

## Not verified
- `[VERIFY]` in `commitInfo.ts`: the exact create table values of `isManaged` and an empty `description`, and the clustering parameter that is left out.
- "Removed" and "Orphan" are tested in the engine, but no button creates them, so they have not been seen on screen.
- The components have no automated tests (that needs a new dependency). No real phone, Safari, Firefox or screen reader was tried.
- The engine has not been compared with a real Delta table (spec scene 12).
- The protocol versions written (reader 1, writer 2) are the protocol's example. What Fabric, Databricks or open-source Delta write by default was not checked.
- The live page still shows step 1 and has not been opened on a phone.
- The licence is not chosen yet. `package.json` says `UNLICENSED` until we add one (the spec suggests MIT).

## Next step
1. Try step 3 on the dev server, then commit and push it.
2. Build order step 4: scene 3 (death by small files) end to end, then show it to five people.
