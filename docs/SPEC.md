# Lakehouse Lab: spec

## Main screen
One table, three linked views:
1. **Files:** each Parquet file as a block. Size = bytes. State = active, removed (still on disk), orphan, or deleted.
2. **Log:** the `_delta_log` commits. Click one to see its JSON actions.
3. **Query:** files skipped and scanned, bytes read, simulated time.

A time slider moves between table versions.

## Delta rules to model
Confirm each against the Delta protocol or docs before coding.

| Rule | Behaviour |
|---|---|
| Commit | A write adds Parquet files, then commits one numbered JSON log entry. Readers see the data only after the commit. |
| Actions | `add`, `remove`, `metaData`, `protocol`, `txn`, `commitInfo` |
| Immutable files | Update and delete rewrite the affected files (copy-on-write). Deletion vectors are a later scene. |
| Remove | A removed file stays on disk until VACUUM. |
| Checkpoint | The log is periodically summarised in a checkpoint. The interval is configurable and differs by engine. |
| Data skipping | Min/max stats per file let a filter skip files. |
| OPTIMIZE | Packs small files into larger ones in a new version. The data does not change. Storage goes UP until VACUUM. |
| Z-order | Clusters related values so that filters skip more files. |
| VACUUM | Deletes files that the table no longer references and that are older than the retention period (default 7 days). |
| Time travel | Needs both the log entries and the old data files. VACUUM can break it. |
| Crash before commit | Leaves orphan files. Readers never see them. No data is corrupted. |
| Blind retry | Appending the same batch twice creates duplicates. |
| Safe retry | A `txn` app id and version, or a MERGE on a key, prevents them. |
| Conflict | Two writers race for the next version. The loser re-checks, then retries or fails, depending on what each one read and changed. |

## Scenes
**Version 1**
1. What is inside a Parquet file (row groups, columns, stats)
2. Your first write (files, then the commit)
3. Death by small files (many tiny appends, slow reads)
4. OPTIMIZE to the rescue (fewer files, but more storage)
5. VACUUM (storage drops, time travel breaks)

**Version 2**

6. Spark dies mid-write (orphans, blind retry, safe retry)
7. Two writers collide
8. Z-order and data skipping
9. Update and delete: copy-on-write vs deletion vectors

**Version 3**

10. Challenges: "This query is slow. Fix it without breaking time travel."
11. Advisor mode
12. Check the simulator against a real Delta table in Docker, and publish the differences

## Version 1 is done when
- Scenes 1 to 5 work, on a phone too
- Every rule used has a test
- A stranger understands scene 3 in under a minute without help
- It is live at a public link, with a README and an open-source licence (MIT suggested)

## Build order
1. Project setup, with an empty page deployed
2. Engine: append, log, read, with tests
3. Files view and Log view
4. Scene 3 end to end. **Show it to five people before going on.**
5. OPTIMIZE, then VACUUM
6. Scenes 1 and 2, then polish and launch

## Out of scope
Accounts, a backend, running real Spark, Iceberg and Hudi, AI chat.
