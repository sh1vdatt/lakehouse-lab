# Status

_Last updated: 2026-12-31 (stages 0 to 9 of the build plan, and a new look)_

All stages of `docs/BUILD_PROMPT.md` are built and committed.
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
| 9 | The same steps on real open-source Delta, compared with the engine: `tools/reality-check/`, `docs/REALITY_CHECK.md` |
| New look | Pastel colours, drawn icons and a harbour in the morning. It replaces the night harbour of the plan. A file in use still has lit windows. A removed one is grey, with its windows crossed out |

## Checks (2026-12-31, this Mac)
- Lint and build pass. 284 unit tests pass.
- 47 browser tests pass in Chromium, and the same 47 in WebKit (Safari's engine): every scene at 1280 and 375 px, scene 3 by keyboard alone, scenes 1 to 5 without WebGL, every challenge, import with no request to another server, reduced motion.
- First load: 135 KB gzipped (limit 150). The town: 257 KB (limit 350).
- Town: 41 draw calls in scene 3 on a wide screen and 28 at phone width (limit 100), no drawing while idle. 60 frames a second on this Mac (Apple M1). With software rendering, 39 on a wide screen and 58 at phone width.
- Text colours pass WCAG AA contrast, with a test.
- 724 of 759 facts are the same on open-source Delta 4.1.0 with Spark 4.1.0. The other 35 come from two known differences, explained in `docs/REALITY_CHECK.md`. Every `npm test` repeats this with the saved results.
- Imported files and rows also match delta-rs 1.7.0 on a made-up table.

## Where the plan and real Delta disagreed
The engine follows open-source Delta 4.1.0.
- **Conflicts:** without partitions, a losing UPDATE or DELETE fails when the winner added **any** file, even if the winner was a plain append. Section 3 of the plan says that a plain append does not matter, because the default is `WriteSerializable`. That is true for Databricks only. Open-source Delta and Fabric use `Serializable`. The first version of scene 7 had the same mistake.
- **Z-order:** the number of output files is rounded down, not up.
- **OPTIMIZE:** it also picks files with more than 5% deleted rows.

## Not verified
- **Firefox.** The test browser does not start on this Mac ("Could not find profile folder"). The `Browser tests` workflow runs it on GitHub after a push.
- **Real phones, and screen readers.** Phone width was tested in a desktop browser only.
- **People.** The five-person test of scene 3 has not been done.
- **The engine against Fabric and Databricks.** Only open-source Delta was compared. For the other two the app follows their documentation.
- Whether Fabric Runtime 2.0 blocks versions older than the retention period. Its documentation does not say.
- How much history a Databricks Compatibility Mode log holds.

## Version 1 is done when
| Item | State |
|---|---|
| Scenes 1 to 5 work, on a phone too | Passes at phone width. No real phone yet |
| With the 3D town, and without it | Yes, both |
| Every rule used has a test | Yes, in `tests/` |
| A stranger understands scene 3 in a minute | Not tested |
| Four of five users explain scene 3 | Not tested |
| Live, with a README and a licence | README and licence are in. Every push to `main` goes live |

## Five-person test of scene 3
1. Say: "This is about how data is stored. Please click through this scene and think aloud." Open `#/scene/3`.
2. Do not explain files, loads, or what the colours mean. If they ask, say "What do you think?"
3. After a minute, ask: "Why was the second table slower?"
4. It passes when four of five say "too many files" in their own words.

## Next step
1. After the push, look at the `Browser tests` run on GitHub: it is the first one with Firefox.
2. Run the five-person test.

`.gitignore` has a `docs` line on purpose. So `BUILD_PROMPT.md`, `ACCURACY.md` and `REALITY_CHECK.md` stay on this Mac only.
