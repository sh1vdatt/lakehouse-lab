# Status

_Last updated: 2026-12-31 (build order step 1: project setup)_

## Done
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

## Not verified
- The GitHub Actions workflow has not run. Nothing has been committed, pushed or deployed.
- GitHub Pages is not yet enabled for the repo (Settings → Pages → Source: "GitHub Actions").
- The live URL (expected: https://sh1vdatt.github.io/lakehouse-lab/) has not been checked.
- The page has not been opened in a real browser or on a phone. Only an HTTP check of `vite preview` was done.
- The licence is not chosen yet. `package.json` says `UNLICENSED` until we add one (the spec suggests MIT).

## Next step
1. Review the changes and the git identity, then commit and push to `main` when ready, and turn on Pages with Source "GitHub Actions".
2. Build order step 2: engine for append, log and read, with tests (`apply(state, action) -> { state, events }`).
