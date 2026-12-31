// Advisor mode: rules that turn a few facts about a real table into advice. Each answer
// says why, what it costs, and which platform it is for. No simulated times here.

export type Platform = 'oss' | 'fabric' | 'databricksManaged' | 'databricksExternal';
export type WritePattern = 'daily' | 'frequent' | 'upserts';
export type QueryPattern = 'everything' | 'oneFilter' | 'twoFilters';

export type AdvisorInput = {
  readonly platform: Platform;
  readonly tableBytes: number;
  readonly fileCount: number;
  readonly writePattern: WritePattern;
  readonly queryPattern: QueryPattern;
  /** How far back people need to read old versions. */
  readonly historyDays: number;
};

export type Advice = {
  readonly topic: 'OPTIMIZE' | 'Layout' | 'VACUUM' | 'Retention' | 'Updates';
  readonly advice: string;
  readonly reason: string;
  readonly cost: string;
  readonly platform: string;
  readonly link: string;
};

const MB = 1024 ** 2;
const GB = 1024 ** 3;
const TB = 1024 ** 4;

const PLATFORM_NAMES: Record<Platform, string> = {
  oss: 'Open-source Delta',
  fabric: 'Fabric Spark, Runtime 2.0',
  databricksManaged: 'Databricks, managed table',
  databricksExternal: 'Databricks, external table',
};

const LINKS = {
  optimize: 'https://docs.delta.io/optimizations-oss/',
  vacuum: 'https://docs.delta.io/delta-utility/#remove-files-no-longer-referenced-by-a-delta-table',
  retention: 'https://docs.delta.io/delta-batch/#data-retention',
  vectors: 'https://docs.delta.io/delta-deletion-vectors/',
  fabricSize: 'https://learn.microsoft.com/en-us/fabric/data-engineering/tune-file-size',
  fabricMaintenance: 'https://learn.microsoft.com/en-us/fabric/data-engineering/lakehouse-table-maintenance',
  databricksSize: 'https://docs.databricks.com/aws/en/tables/tune-file-size',
  predictive: 'https://docs.databricks.com/aws/en/optimizations/predictive-optimization',
  clustering: 'https://docs.databricks.com/aws/en/tables/clustering',
  databricksHistory: 'https://learn.microsoft.com/en-us/azure/databricks/tables/history',
} as const;

/**
 * The file size OPTIMIZE aims for.
 * - Open source: 1 GB. https://learn.microsoft.com/en-us/fabric/data-engineering/table-compaction
 * - Fabric Runtime 2.0: 128 MB below 10 GB, then a straight line to 1 GB at 10 TB (`LINKS.fabricSize`).
 * - Databricks: 256 MB below 2.56 TB, then a straight line to 1 GB at 10 TB (`LINKS.databricksSize`).
 */
export function targetFileSize(platform: Platform, tableBytes: number): number {
  const between = (fromTable: number, fromFile: number) => {
    const share = Math.min(1, Math.max(0, (tableBytes - fromTable) / (10 * TB - fromTable)));
    return fromFile + share * (GB - fromFile);
  };
  switch (platform) {
    case 'oss':
      return GB;
    case 'fabric':
      return between(10 * GB, 128 * MB);
    case 'databricksManaged':
    case 'databricksExternal':
      return between(2.56 * TB, 256 * MB);
  }
}

/** Rule of thumb, ours: files below half the target are worth compacting. */
const SMALL_FILE_SHARE = 0.5;
const DEFAULT_RETENTION_DAYS = 7;

export function advise(input: AdvisorInput): Advice[] {
  const { platform, tableBytes, fileCount, writePattern, queryPattern, historyDays } = input;
  const name = PLATFORM_NAMES[platform];
  const isDatabricks = platform === 'databricksManaged' || platform === 'databricksExternal';
  const isAutomatic = platform === 'databricksManaged';
  const target = targetFileSize(platform, tableBytes);
  const filesAfter = Math.max(1, Math.ceil(tableBytes / target));
  const average = tableBytes / Math.max(1, fileCount);
  const isFragmented = fileCount > filesAfter * 2 && average < target * SMALL_FILE_SHARE;
  const sizeLink = platform === 'oss' ? LINKS.optimize : platform === 'fabric' ? LINKS.fabricSize : LINKS.databricksSize;
  const result: Advice[] = [];
  const add = (advice: Omit<Advice, 'platform'>) => result.push({ ...advice, platform: name });

  const sizes = `Your files average ${size(average)}. The target for this table is about ${size(target)}, so about ${filesAfter.toLocaleString('en')} ${filesAfter === 1 ? 'file' : 'files'} instead of ${fileCount.toLocaleString('en')}.`;
  if (isAutomatic) {
    add({
      topic: 'OPTIMIZE',
      advice: 'Leave it to predictive optimization. First check that it is on for this table.',
      reason: `Databricks runs OPTIMIZE and VACUUM for managed tables by itself. ${isFragmented ? `${sizes} If that does not improve, it may be turned off.` : 'Your file sizes look fine.'}`,
      cost: 'You pay for the compute it uses, and you do not choose the moment.',
      link: LINKS.predictive,
    });
  } else if (isFragmented) {
    add({
      topic: 'OPTIMIZE',
      advice: writePattern === 'daily' ? 'Run OPTIMIZE now, then again when small files build up.' : 'Run OPTIMIZE now, then on a schedule, for example once a day.',
      reason: `${sizes} Each file a query opens costs time, whatever its size.`,
      cost: `It rewrites up to ${size(tableBytes)}. Storage can grow by the same amount until VACUUM removes the old files.${writePattern === 'upserts' ? ' It can also conflict with updates, so run it when they are quiet.' : ''}`,
      link: sizeLink,
    });
  } else {
    add({
      topic: 'OPTIMIZE',
      advice: writePattern === 'frequent' ? 'Not needed now. Check again soon, because frequent loads add small files.' : 'Not needed now.',
      reason: `Your files average ${size(average)}, and the target for this table is about ${size(target)}. There is little to gain.`,
      cost: 'A rewrite now would use compute and storage for almost no faster queries.',
      link: sizeLink,
    });
  }

  if (queryPattern !== 'everything') {
    const columns = queryPattern === 'oneFilter' ? 'the column people filter on' : 'the two columns people filter on';
    if (filesAfter < 4) {
      add({
        topic: 'Layout',
        advice: 'Do not sort or cluster this table.',
        reason: `At the target size it has only ${filesAfter} ${filesAfter === 1 ? 'file' : 'files'}. Skipping files needs files to skip.`,
        cost: 'Filters read most of the table, but the table is small.',
        link: LINKS.optimize,
      });
    } else if (isDatabricks) {
      add({
        topic: 'Layout',
        advice: `Use liquid clustering on ${columns}, not Z-order.`,
        reason: 'Databricks recommends it for new tables. Predictive optimization does not run Z-order.',
        cost: `${queryPattern === 'twoFilters' ? 'Each filter gets less benefit than it would alone. ' : ''}Clustering uses compute as new data arrives.`,
        link: LINKS.clustering,
      });
    } else {
      add({
        topic: 'Layout',
        advice: `Z-order by ${columns}.`,
        reason: 'Similar values end up in the same files, so a filter can skip the others.',
        cost: `Every run rewrites all the files again, unlike plain OPTIMIZE.${queryPattern === 'twoFilters' ? ' Two columns share the effect, so each filter gains less.' : ' Filters on other columns gain nothing.'}`,
        link: LINKS.optimize,
      });
    }
  }

  const keepsMore = historyDays > DEFAULT_RETENTION_DAYS;
  add(
    keepsMore
      ? {
          topic: 'Retention',
          advice: `Set delta.deletedFileRetentionDuration to ${historyDays} days${historyDays > 30 ? ', and delta.logRetentionDuration to at least the same' : ''}.`,
          reason: `The default is 7 days. After that, VACUUM may delete files that older versions need.${historyDays > 30 ? ' Log entries are kept for 30 days by default, and time travel needs both.' : ''}`,
          cost: writePattern === 'daily' ? 'You store every replaced file for longer.' : 'You store every replaced file for longer. With many small loads or updates, that can be more than the table itself.',
          link: isDatabricks ? LINKS.databricksHistory : LINKS.retention,
        }
      : {
          topic: 'Retention',
          advice: 'Keep the default of 7 days. Do not go lower.',
          reason: 'A shorter period can delete files that a long query or an unfinished write still needs.',
          cost: 'You store a week of replaced files.',
          link: LINKS.vacuum,
        },
  );

  if (!isAutomatic) {
    add({
      topic: 'VACUUM',
      advice: 'Schedule VACUUM, for example once a week.',
      reason: 'Nothing deletes old files for you here. Without VACUUM, storage only grows.',
      cost: `Versions older than ${Math.max(historyDays, DEFAULT_RETENTION_DAYS)} days can no longer be read.`,
      link: platform === 'fabric' ? LINKS.fabricMaintenance : LINKS.vacuum,
    });
  }

  if (writePattern === 'upserts') {
    add({
      topic: 'Updates',
      advice: 'Turn on deletion vectors if they are not on yet.',
      reason: 'Changing one row then marks it, and does not rewrite the whole file.',
      cost: 'Every read must apply the marks until the files are rewritten. Older readers cannot open the table at all.',
      link: LINKS.vectors,
    });
  }
  return result;
}

function size(bytes: number): string {
  if (bytes >= TB) return `${trim(bytes / TB)} TB`;
  if (bytes >= GB) return `${trim(bytes / GB)} GB`;
  if (bytes >= MB) return `${trim(bytes / MB)} MB`;
  return `${trim(bytes / 1024)} KB`;
}

const trim = (value: number) => (value >= 100 ? value.toFixed(0) : value.toFixed(1).replace(/\.0$/, ''));
