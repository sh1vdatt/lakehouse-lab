// Writes docs/REALITY_CHECK.md from the comparison that the tests use. Run: npm run docs:reality
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
type Reality = typeof import('../tests/reality');
const { module } = await runnerImport<Reality>(path('../tests/reality.ts'), { configFile: false, root: path('..'), logLevel: 'error' });
const { cases, compareAll, isKnown, KNOWN_DIFFERENCES, races, saved, TOPICS } = module;

const checks = await compareAll();
const isEqual = ({ ours, real }: (typeof checks)[number]) => ours === real;
const unexpected = checks.filter((check) => !isEqual(check) && !isKnown(check));
if (unexpected.length > 0) throw new Error(`${unexpected.length} unexpected differences. Run npm test to see them.`);

const about = saved<{ spark: string; java: string; cores: number; ranAt: number }>('about');
const writers = Object.keys(races.writes).length;
const row = (...cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
const topics = Object.entries(TOPICS).map(([topic, title]) => {
  const mine = checks.filter((check) => check.topic === topic);
  const equal = mine.filter(isEqual).length;
  return row(title, mine.length, equal, mine.length - equal || '');
});

writeFileSync(path('../docs/REALITY_CHECK.md'), `# Reality check: the engine against real Delta

<!-- Written by npm run docs:reality. Edit tools/write-reality-check.ts instead. -->

We ran the same steps on our engine and on open-source Delta 4.1.0 (Spark ${about.spark}, Java ${about.java}, ${about.cores} cores, local disk), and compared the results.
**${checks.filter(isEqual).length} of ${checks.length} facts are equal. The other ${checks.filter((check) => !isEqual(check)).length} come from ${KNOWN_DIFFERENCES.length} known differences, explained below.**

Last run on real Delta: ${new Date(about.ranAt).toISOString().slice(0, 10)}. The results are saved in \`tests/fixtures/spark\`, so every \`npm test\` repeats the comparison without Docker. All data is made up.

## What was compared

| What | Facts | Equal | Known difference |
|---|---|---|---|
${topics.join('\n')}

File sizes and times are never compared: ours are simulated.

## The cases

${cases.map(({ title }) => `- ${title}`).join('\n')}
- Write conflicts: ${writers} kinds of writes, every pair in both orders, with and without deletion vectors. That is ${2 * writers * writers} races. Each writer is stopped just before its commit with Delta's own test hook, so both really start from the same version.

## What was wrong in the engine, and is fixed

1. **Write conflicts.** The engine let an UPDATE or DELETE commit after a plain append. Open-source Delta fails it with \`ConcurrentAppendException\`, and [Fabric documents the same](https://learn.microsoft.com/en-us/fabric/data-engineering/delta-lake-concurrency-control). Only [the default level of Databricks](https://docs.databricks.com/aws/en/optimizations/isolation/isolation-levels) lets both commit. Scene 7 said the wrong thing too.
2. **Overlapping deletes.** When two deletes covered some of the same rows, the engine counted those rows twice.
3. **Ranges after a clean-up of deletion vectors.** They stayed too wide. Now they shrink, as in the real files.
4. **Deletion vector files.** The engine wrote one for each data file. Delta puts the vectors of one commit in one file (up to about 2 MB).
5. **Small log details.** Two writer features were missing on tables with deletion vectors, \`CREATE TABLE\` was not marked as a blind append, and some actions had another order.

It also settled an open question: Spark writes an empty table description as \`null\`.

## Known differences

${KNOWN_DIFFERENCES.map(({ title, why }, index) => `${index + 1}. **${title}** ${why}`).join('\n')}

## Also good to know

- After VACUUM deleted the files of an old version, \`COUNT(*)\` on that version still worked. Delta takes it from the row counts in the log. A query that reads a column failed.
- One result depends on our setup. Without deletion vectors, a DELETE that changed two small files wrote two new files, as in the engine. We ran that case again with 1 core instead of 4, and Spark combined them into one file.

## Not covered

- Fabric and Databricks. They can differ from open-source Delta.
- Partitioned tables, MERGE, streaming, liquid clustering and cloud storage.
- Real speed and real file sizes.

## Run it again

It needs Docker. With [Colima](https://github.com/abiosoft/colima) on a Mac, run \`colima start\` first and \`colima stop\` at the end.

\`\`\`sh
tools/reality-check/run.sh      # about 2 minutes, updates the saved results
npm test                        # compares the engine with them
npm run docs:reality            # writes this file
\`\`\`
`);
