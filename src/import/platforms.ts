import type { ImportPlatform } from './types';

// Data only: how to get a log out of each platform, and how the platforms differ.

type Link = { readonly text: string; readonly url: string };
export type ExportGuide = { readonly title: string; readonly steps: string; readonly links: readonly Link[] };

export type PlatformInfo = {
  readonly name: string;
  readonly guides: readonly ExportGuide[];
};

const PROTOCOL = 'https://github.com/delta-io/delta/blob/master/PROTOCOL.md';

export const PLATFORMS: Readonly<Record<Exclude<ImportPlatform, 'unknown'>, PlatformInfo>> = {
  oss: {
    name: 'Open source',
    guides: [
      {
        title: 'Any table',
        steps: 'Copy the _delta_log folder from the path of the table.',
        links: [{ text: 'Delta protocol', url: `${PROTOCOL}#delta-log-entries` }],
      },
    ],
  },
  fabric: {
    name: 'Microsoft Fabric',
    guides: [
      {
        title: 'Lakehouse table',
        steps:
          'Azure Storage Explorer can download the folder from OneLake. The Lakehouse explorer can also download table files, if your tenant allows apps outside Fabric. OneLake file explorer works on Windows, but you must open each file once to download it.',
        links: [
          { text: 'Storage Explorer', url: 'https://learn.microsoft.com/en-us/fabric/onelake/onelake-azure-storage-explorer' },
          { text: 'Lakehouse explorer', url: 'https://learn.microsoft.com/en-us/fabric/data-engineering/navigate-lakehouse-explorer' },
          { text: 'OneLake file explorer', url: 'https://learn.microsoft.com/en-us/fabric/onelake/onelake-file-explorer' },
        ],
      },
      {
        title: 'Warehouse table',
        steps: 'Use the same tools. A background process publishes the log after each transaction, so it can lag behind. Publishing can also be paused.',
        links: [{ text: 'Warehouse Delta logs', url: 'https://learn.microsoft.com/en-us/fabric/data-warehouse/query-delta-lake-logs' }],
      },
    ],
  },
  databricks: {
    name: 'Databricks',
    guides: [
      {
        title: 'External table',
        steps: 'Copy the _delta_log folder from your own cloud storage.',
        links: [{ text: 'External tables', url: 'https://learn.microsoft.com/en-us/azure/databricks/tables/external' }],
      },
      {
        title: 'Managed table',
        steps:
          'Reading by path is not supported. Compatibility Mode makes a read-only copy at a location you choose. We have not confirmed how much history the log of that copy holds.',
        links: [
          { text: 'Managed tables', url: 'https://docs.databricks.com/aws/en/tables/managed' },
          { text: 'Compatibility Mode', url: 'https://docs.databricks.com/aws/en/external-access/compatibility-mode' },
        ],
      },
    ],
  },
};

export const DIFFERENCES: readonly {
  readonly topic: string;
  readonly oss: string;
  readonly fabric: string;
  readonly databricks: string;
}[] = [
  {
    topic: 'OPTIMIZE target',
    oss: '1 GB',
    fabric: '128 MB to 1 GB, by table size (Runtime 2.0). 1 GB on Runtime 1.3, unless adaptive size is on',
    databricks: '256 MB to 1 GB, by table size',
  },
  {
    topic: 'Who runs OPTIMIZE and VACUUM',
    oss: 'You',
    fabric: 'You, by hand or on a schedule',
    databricks: 'Predictive optimization for managed tables, on by default. You, for external tables',
  },
  { topic: 'VACUUM keeps removed files for', oss: '7 days', fabric: '7 days', databricks: '7 days' },
  {
    topic: 'Also',
    oss: 'Nothing extra',
    fabric: 'V-Order: extra sorting and compression inside Parquet files',
    databricks: 'Catalog commits: the catalog decides which commits count',
  },
];

export const DIFFERENCE_LINKS: readonly Link[] = [
  { text: 'Fabric compaction', url: 'https://learn.microsoft.com/en-us/fabric/data-engineering/table-compaction' },
  { text: 'Fabric file sizes', url: 'https://learn.microsoft.com/en-us/fabric/data-engineering/tune-file-size' },
  { text: 'Fabric maintenance', url: 'https://learn.microsoft.com/en-us/fabric/data-engineering/lakehouse-table-maintenance' },
  { text: 'Databricks file sizes', url: 'https://docs.databricks.com/aws/en/tables/tune-file-size' },
  { text: 'Predictive optimization', url: 'https://docs.databricks.com/aws/en/optimizations/predictive-optimization' },
  { text: 'Databricks upgrades', url: 'https://docs.databricks.com/aws/en/tables/automatic-upgrades' },
];
