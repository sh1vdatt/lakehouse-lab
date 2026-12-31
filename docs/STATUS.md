# Status

_Last updated: 2026-12-31 (stages 0 to 8 of the build plan)_

Stages 0 to 8 of `docs/BUILD_PROMPT.md` are built and committed locally. **Nothing is pushed: the live site still shows step 1.**
What is real, simplified or invented is listed in `src/ui/accuracy.ts` (shown in the app, and written to `docs/ACCURACY.md`).

## Done

| Stage | What |
|---|---|
| 0 | Rules, spec and dependencies updated |
| 1 | Simulated query cost, checkpoints, scene 3 |
| 2 | OPTIMIZE, VACUUM, time slider, scenes 4 and 5 |
| 3 | 3D harbour town, loaded only when it opens |
| 4 | Scenes 1 and 2, MIT licence, preview image, README |
| 5 | Opens a real `_delta_log` folder in the browser |
| 6 | Scenes 6 and 7: crashes, retries, conflicts |
| 7 | Scenes 8 and 9: Z-order, deletion vectors |
| 8 | Four challenges and the advisor |

## Checks (2026-12-31, this Mac)
- Lint and build pass. 243 unit tests pass.
- 47 browser tests pass in Chromium, and the same 47 in WebKit (Safari's engine): every scene at 1280 and 375 px, scene 3 by keyboard alone, scenes 1 to 5 without WebGL, every challenge, import with no request to another server, reduced motion.
- First load: 126 KB gzipped (limit 150). The town: 254 KB (limit 350).
- Town: 18 draw calls in scene 3 (limit 100), no drawing while idle, 59 frames a second with software rendering.
- Text colours pass WCAG AA contrast, with a test.
- Imported files and rows match delta-rs 1.7.0 on a made-up table.

## Where the plan and the Delta source disagreed
The engine follows the source of open-source Delta 4.1.0.
- **Conflicts:** without partitions, a losing UPDATE or DELETE fails when the winner added any file that was not a blind append, even if they touched different files. The plan said only "the same files".
- **Z-order:** the number of output files is rounded down, not up.
- **OPTIMIZE:** it also picks files with more than 5% deleted rows.

## Not verified
- **Firefox.** The test browser does not start on this Mac ("Could not find profile folder"). The `Browser tests` workflow runs it on GitHub after a push.
- **Real phones, and screen readers.** Phone width was tested in a desktop browser only.
- **People.** The five-person test of scene 3 has not been done.
- **The engine against open-source Delta on Spark** (stage 9). Not started: the plan says to ask first, and Docker is not installed here.
- How Spark writes an empty table description (`[VERIFY]` in `commitInfo.ts`).
- Whether Fabric Runtime 2.0 blocks versions older than the retention period.
- How much history a Databricks Compatibility Mode log holds.

## Version 1 is done when
| Item | State |
|---|---|
| Scenes 1 to 5 work, on a phone too | Passes at phone width. No real phone yet |
| With the 3D town, and without it | Yes, both |
| Every rule used has a test | Yes, in `tests/` |
| A stranger understands scene 3 in a minute | Not tested |
| Four of five users explain scene 3 | Not tested |
| Live, with a README and a licence | README and licence are ready. Not pushed |

## Five-person test of scene 3
1. Say: "This is about how data is stored. Please click through this scene and think aloud." Open `#/scene/3`.
2. Do not explain files, loads, or what the colours mean. If they ask, say "What do you think?"
3. After a minute, ask: "Why was the second table slower?"
4. It passes when four of five say "too many files" in their own words.

## Next step
1. Decide about `.gitignore`: it has an uncommitted `docs` line, so new files in `docs/` are not saved to git.
2. Try the app, run the five-person test, then push.
3. Decide about stage 9.
