// What is real, what is simplified and what is invented. The app shows this page, and
// `npm run docs:accuracy` writes the same text to docs/ACCURACY.md.

export type AccuracySection = { readonly title: string; readonly intro: string; readonly items: readonly string[] };

export const ACCURACY: readonly AccuracySection[] = [
  {
    title: 'Real',
    intro: 'These rules follow the Delta protocol, the public documentation or the source code of open-source Delta 4.1.0. Each has a link in the code and a test. We also ran the same steps on open-source Delta 4.1.0 with Spark 4.1.0, and compared the commits, files, rows, checkpoints, VACUUM results and write conflicts.',
    items: [
      'Commits: file names, JSON actions, and working out a version by replaying the log.',
      'Files from one write become visible together, at the commit.',
      'Checkpoints: open-source Delta writes one every 10 commits by default, never at version 0. Readers start at the newest usable one.',
      'Skipping files with the lowest and highest value of each column.',
      'OPTIMIZE: which files it picks (under 1 GB), how it groups them, and that a second run does nothing.',
      'Z-order rewrites every file on every run.',
      'VACUUM: a removed file waits from the moment it was removed. An orphan waits from the moment it was written. The default is 7 days.',
      'Time travel needs both the log and the data files. Newer engines also refuse versions older than the retention period. That is a switch in free play.',
      'Safe retries with an application id and version.',
      'Conflicts between two writers on a table without partitions, with the isolation level of open-source Delta and Fabric (Serializable).',
      'Deletion vectors: a data file plus a vector is a new logical file, and the row count in the log stays the physical one.',
    ],
  },
  {
    title: 'Simplified',
    intro: 'True in direction, but real engines do more.',
    items: [
      'A query reads whole files, with one worker and no cache. Only scene 1 looks inside a file.',
      'The sample table has no partitions.',
      'Every platform shares one engine here, with the defaults of open-source Delta. Fabric Runtime 2.0 and Databricks pick the OPTIMIZE target from the table size.',
      'Databricks lets more writes through than the lab. By default, a plain append does not make an UPDATE or DELETE fail there, and it can resolve some conflicts row by row.',
      'Two-column Z-order is a simple grid. Real Z-order interleaves the bits of the values.',
      'VACUUM writes nothing to the log here. Open-source Delta adds two commits without files, VACUUM START and VACUUM END, on most storage types except S3.',
      'VACUUM has no RETAIN option here. Delta 4.1 ignores it unless it is 0, and uses the table property instead.',
      'Old log files are never cleaned up here. Real tables delete them after 30 days by default.',
      'The lab keeps no rows, only counts and ranges. A delete assumes that rows are spread evenly over the range of a file.',
      'Without deletion vectors, a DELETE or UPDATE writes one new file for each changed file. Spark can combine small ones: it did in our test with one core.',
      'When a file is rewritten after a DELETE, only the range of the column in the filter gets smaller. Real files get new ranges for every column.',
      'A DELETE that empties a whole file writes nothing here. Open-source Delta leaves one small unused file behind, which VACUUM deletes later.',
      'A query here always opens its files. Real Delta can answer COUNT(*) from the log alone, even when VACUUM has deleted the files.',
    ],
  },
  {
    title: 'Invented',
    intro: 'These numbers only show direction and rough size. They are labelled "simulated" in the app.',
    items: [
      'All query times: 20 ms for a checkpoint, 5 ms for a commit, 50 ms to open a file, 100 MB per second to read, 10 ms to apply a deletion vector.',
      'The orders table, its values, and the file sizes: 20 bytes a row plus 1,000 bytes a file.',
      'The size of a deletion vector: 1,000 bytes.',
      'The Parquet file in scene 1 and its times.',
      'The advisor calls a file small when it is under half of the target size. That is our rule of thumb.',
    ],
  },
  {
    title: 'Not confirmed yet',
    intro: 'We could not check these.',
    items: [
      'Whether Fabric Runtime 2.0 also blocks versions older than the retention period. It uses Delta 4.2, so it probably does, but its documentation only says that the old files must still exist.',
      'How much history the log of a Databricks Compatibility Mode copy holds.',
    ],
  },
];
