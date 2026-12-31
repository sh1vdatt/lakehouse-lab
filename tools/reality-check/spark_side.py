"""Runs the steps of cases.json on open-source Delta and saves what really happened.

run.sh starts this inside a container that has no network. It is not part of the app.
All data is made up.
"""

import json
import re
import shutil
import sys
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from pyspark import InheritableThread
from pyspark.sql import SparkSession, functions as F

CASES, OUT = Path(sys.argv[1]), Path(sys.argv[2])
# Inside the container: file times then come from the same clock as Spark's own.
WORK = Path("/tmp/reality-check")
SCHEMA = "order_id BIGINT, customer_id BIGINT, order_date DATE, amount DOUBLE"
STEP_TIMEOUT_S = 60


def now_ms():
    return int(time.time() * 1000)


def error_of(error):
    """The Java class and Spark's error condition. PySpark keeps the Java error in `_origin`."""
    java = getattr(error, "java_exception", None) or getattr(error, "_origin", None)
    if java is None:
        return {"class": type(error).__name__, "condition": None}
    name, condition = java.getClass().getSimpleName(), None
    while java is not None and condition is None:
        found = re.match(r"^\[([A-Z0-9_.]+)\]", java.getMessage() or "")
        condition = found.group(1) if found else None
        java = java.getCause()
    return {"class": name, "condition": condition}


class HeldWrite:
    """A write that stops just before its commit.

    Delta has a test hook for this: PhaseLockingTransactionExecutionObserver. The write
    then waits at `beginDoCommit`, after its files are written and before the log changes.
    https://github.com/delta-io/delta/blob/v4.1.0/spark/src/main/scala/org/apache/spark/sql/delta/fuzzer/PhaseLockingTransactionExecutionObserver.scala
    """

    def __init__(self, spark, work):
        self.jvm = spark.sparkContext._jvm
        delta = self.jvm.org.apache.spark.sql.delta
        module = lambda package, name: getattr(getattr(package, f"{name}$"), "MODULE$")
        self.holder = module(delta, "TransactionExecutionObserver")
        self.no_op = module(delta, "NoOpTransactionExecutionObserver")
        self.phases = module(delta.fuzzer, "OptimisticTransactionPhases").forName("held")
        self.observer = delta.fuzzer.PhaseLockingTransactionExecutionObserver(self.phases)
        # OPTIMIZE may start a second transaction after a conflict. That one runs freely.
        self.observer.setNextObserver(self.no_op, True)
        for phase in (self.phases.initialPhase(), self.phases.preparePhase(), self.phases.backfillPhase(), self.phases.postCommitPhase()):
            phase.entryBarrier().unblock()
        self.phases.postCommitPhase().exitBarrier().unblock()
        self.work, self.error, self.java_thread = work, None, None
        self.thread = InheritableThread(target=self._run)
        self.thread.start()
        self._wait_for_commit()

    def _run(self):
        self.java_thread = self.jvm.java.lang.Thread.currentThread()
        self.holder.setObserver(self.observer)
        try:
            self.work()
        except Exception as error:
            self.error = error_of(error)
        finally:
            self.holder.setObserver(self.no_op)

    def _wait_for_commit(self):
        deadline = time.time() + STEP_TIMEOUT_S
        while not self.phases.commitPhase().hasReached():
            if not self.thread.is_alive():
                raise RuntimeError(f"The write ended before its commit: {self.error}")
            if time.time() > deadline:
                raise TimeoutError("The write did not reach its commit")
            time.sleep(0.02)

    def commit(self):
        self.phases.commitPhase().entryBarrier().unblock()
        return self._end()

    def crash(self):
        """The job dies: its files are in storage, but nothing reaches the log."""
        self.java_thread.interrupt()
        return self._end()

    def _end(self):
        self.thread.join(STEP_TIMEOUT_S)
        if self.thread.is_alive():
            raise TimeoutError("The write did not end")
        return self.error


class Table:
    def __init__(self, spark, name, settings, copy_of=None):
        self.spark = spark.newSession()
        self.folder = WORK / name
        self.sql_name = f"delta.`{self.folder}`"
        self.next_order_id = 1
        self.held = {}
        self.apply_settings(settings)
        if copy_of is not None:
            shutil.copytree(copy_of.folder, self.folder)
            self.next_order_id = copy_of.next_order_id
            return
        properties = {}
        if settings.get("deletionVectors"):
            properties["delta.enableDeletionVectors"] = "true"
        if "checkpointInterval" in settings:
            properties["delta.checkpointInterval"] = str(settings["checkpointInterval"])
        if "deletedFileRetentionMs" in settings:
            properties["delta.deletedFileRetentionDuration"] = f"interval {settings['deletedFileRetentionMs'] // 1000} seconds"
        listed = ", ".join(f"'{key}' = '{value}'" for key, value in properties.items())
        table = name.replace("-", "_")
        self.spark.sql(f"CREATE TABLE {table} ({SCHEMA}) USING delta" + (f" TBLPROPERTIES ({listed})" if listed else ""))
        made = WORK / "warehouse" / table
        # A managed table, as in the engine. From here on it is used by its folder.
        made.rename(self.folder)

    def apply_settings(self, settings):
        delta = "spark.databricks.delta"
        for key, conf in (
            ("optimizeMinFileSize", f"{delta}.optimize.minFileSize"),
            ("optimizeTargetFileSize", f"{delta}.optimize.maxFileSize"),
            ("blockTimeTravelPastRetention", f"{delta}.vacuum.enforceTimeTravelWithinDeletedFileRetentionDuration"),
        ):
            if key in settings:
                self.spark.conf.set(conf, str(settings[key]).lower())

    # The log and the folder, read as plain files.

    def versions(self):
        return sorted(int(path.stem) for path in (self.folder / "_delta_log").glob("*.json") if path.stem.isdigit())

    def data_files(self):
        """Every file outside the log, without Hadoop's hidden checksum files."""
        return sorted(path.name for path in self.folder.iterdir() if path.is_file() and not path.name.startswith("."))

    def unused_files(self):
        """Files that no commit ever mentioned, with their number of rows. None for a deletion vector file."""
        log = "".join(path.read_text() for path in (self.folder / "_delta_log").glob("*.json"))
        vectors = set(re.findall(r'"pathOrInlineDv":"([^"]+)"', log))
        rows = lambda name: self.spark.read.parquet(str(self.folder / name)).count()
        # A vector's file name is stored in an encoded form, so here only their number counts.
        unused = [name for name in self.data_files() if name.endswith(".parquet") and name not in log]
        extra = len([name for name in self.data_files() if name.endswith(".bin")]) - len(vectors)
        return [rows(name) for name in unused] + [None] * max(0, extra)

    # One method for each kind of step. Each returns what it saw.

    def write(self, step):
        """The work of a write, ready to start."""
        kind = step.get("kind", step["type"] if "type" in step else None)
        if kind == "append":
            files, rows = step["fileCount"], step["rowsPerFile"]
            first = step.get("firstOrderId", self.next_order_id)
            self.next_order_id = max(self.next_order_id, first + files * rows)
            frame = self.spark.range(first, first + files * rows, 1, files).selectExpr(
                "id AS order_id",
                "CAST(id * 7919 % 100000 + 1 AS BIGINT) AS customer_id",
                "DATE'2026-01-01' AS order_date",
                "CAST(id * 7793 % 49901 / 100 + 1 AS DOUBLE) AS amount",
            )
            writer = frame.write.format("delta").mode("append")
            if "txn" in step:
                writer = writer.option("txnAppId", step["txn"]["appId"]).option("txnVersion", step["txn"]["version"])
            return lambda: writer.save(str(self.folder))
        if kind == "optimize":
            if step.get("purge"):
                return lambda: self.spark.sql(f"REORG TABLE {self.sql_name} APPLY (PURGE)").collect()
            order = f" ZORDER BY ({', '.join(step['zOrderBy'])})" if step.get("zOrderBy") else ""
            return lambda: self.spark.sql(f"OPTIMIZE {self.sql_name}{order}").collect()
        where = self.where(step["filter"])
        if kind == "delete":
            return lambda: self.spark.sql(f"DELETE FROM {self.sql_name} WHERE {where}").collect()
        if kind == "update":
            return lambda: self.spark.sql(f"UPDATE {self.sql_name} SET order_date = current_date() WHERE {where}").collect()
        raise ValueError(f"Unknown write: {step}")

    @staticmethod
    def where(filter):
        column, low, high = filter["column"], filter["min"], filter["max"]
        return f"{column} = {low}" if low == high else f"{column} BETWEEN {low} AND {high}"

    def append(self, step):
        self.write(step)()

    optimize = delete = update = append

    def read(self, step):
        reader = self.spark.read.format("delta")
        if "version" in step:
            reader = reader.option("versionAsOf", step["version"])
        seen = {}
        try:
            frame = reader.load(str(self.folder))
            if "filter" in step:
                frame = frame.where(self.where(step["filter"]))
            seen["filesRead"] = sorted(name.rsplit("/", 1)[-1] for name in frame.inputFiles())
            # Delta can answer COUNT(*) from the log alone, so it is recorded on its own.
            seen["countOnly"] = frame.count()
            row = frame.agg(F.count("*").alias("rows"), F.sum("amount"), F.sum("order_id")).first()
            seen["rows"] = row["rows"]
        except Exception as error:
            seen["error"] = error_of(error)
        return seen

    def vacuum(self, step):
        dry_run = step.get("dryRun", False)
        rows = self.spark.sql(f"VACUUM {self.sql_name}{' DRY RUN' if dry_run else ''}").collect()
        return {"listed": sorted(row[0].rsplit("/", 1)[-1] for row in rows)} if dry_run else {}

    def beginWrite(self, step):
        self.held[step["id"]] = HeldWrite(self.spark, self.write(step["write"]))

    def commitWrite(self, step):
        error = self.held.pop(step["id"]).commit()
        return {"error": error} if error else {}

    def crashWrite(self, step):
        error = self.held.pop(step["id"]).crash()
        return {"stoppedBy": error["class"] if error else None}

    def wait(self, step):
        time.sleep(step["ms"] / 1000)

    def set(self, step):
        self.apply_settings(step["settings"])

    def run(self, step):
        files, versions = set(self.data_files()), len(self.versions())
        started = now_ms()
        seen = getattr(self, step["type"])(step) or {}
        finished = now_ms()
        after = set(self.data_files())
        new_versions = self.versions()[versions:]
        return {
            "type": step["type"],
            "startedAt": started,
            "finishedAt": finished,
            **({"versions": new_versions} if new_versions else {}),
            **({"newFiles": sorted(after - files)} if after - files else {}),
            **({"goneFiles": sorted(files - after)} if files - after else {}),
            **seen,
        }

    def save(self, name, steps):
        log = self.folder / "_delta_log"
        shutil.copytree(log, OUT / name / "_delta_log", ignore=shutil.ignore_patterns(".*"))
        commits = [[json.loads(line) for line in (log / f"{version:020}.json").read_text().splitlines()] for version in self.versions()]
        checkpoints = sorted({int(path.name[:20]) for path in log.glob("*.checkpoint*.parquet")})
        write_json(OUT / f"{name}.json", {"name": name, "steps": steps, "checkpoints": checkpoints, "unused": self.unused_files(), "commits": commits})


def write_json(path, value):
    path.write_text(json.dumps(value, separators=(",", ":")) + "\n")


def expand(steps):
    for step in steps:
        plain = {key: value for key, value in step.items() if key != "times"}
        yield from (plain for _ in range(step.get("times", 1)))


def run_case(spark, case):
    started = time.time()
    table = Table(spark, case["name"], case.get("settings", {}))
    table.save(case["name"], [table.run(step) for step in expand(case["steps"])])
    print(f"  {case['name']}: {time.time() - started:.0f} s", flush=True)


def start_races(spark, pool, races, vectors):
    """Every pair of writes, each on its own copy of the same table."""
    label = "vectors" if vectors else "plain"
    settings = {"deletionVectors": vectors}
    base = Table(spark, f"race-{label}", settings)
    for step in expand(races["base"]):
        base.run(step)

    def race(first, second):
        table = Table(spark, f"race-{label}-{first}-{second}", settings, copy_of=base)
        writes = [HeldWrite(table.spark, table.write(races["writes"][name])) for name in (first, second)]
        errors = [write.commit() for write in writes]
        return {"first": first, "second": second, "errors": errors, "version": table.versions()[-1], "unused": table.unused_files()}

    names = races["writes"]
    return [pool.submit(race, first, second) for first in names for second in names]


def main():
    plan = json.loads(CASES.read_text())
    wanted = set(sys.argv[3:])
    shutil.rmtree(WORK, ignore_errors=True)
    WORK.mkdir(parents=True)
    OUT.mkdir()
    spark = SparkSession.builder.config("spark.sql.warehouse.dir", str(WORK / "warehouse")).getOrCreate()
    spark.sparkContext.setLogLevel("OFF")
    # Two cases spend most of their time waiting, so they start first and all others run next to them.
    cases = sorted(
        (case for case in plan["cases"] if not wanted or case["name"] in wanted),
        key=lambda case: -sum(step.get("ms", 0) for step in case["steps"]),
    )
    with ThreadPoolExecutor(5) as pool:
        jobs = [pool.submit(run_case, spark, case) for case in cases]
        races = {}
        if not wanted or "races" in wanted:
            races = {name: start_races(spark, pool, plan["races"], name == "vectors") for name in ("plain", "vectors")}
    failures = [job.exception() for job in jobs + sum(races.values(), []) if job.exception()]
    for error in failures:
        traceback.print_exception(error)
    if races and not failures:
        write_json(OUT / "races.json", {name: [job.result() for job in started] for name, started in races.items()})
    java = spark.sparkContext._jvm
    write_json(OUT / "about.json", {
        "spark": spark.version,
        "java": java.java.lang.System.getProperty("java.version"),
        "scala": java.scala.util.Properties.versionNumberString(),
        "cores": spark.sparkContext.defaultParallelism,
        "ranAt": now_ms(),
    })
    spark.stop()
    sys.exit(1 if failures else 0)


main()
