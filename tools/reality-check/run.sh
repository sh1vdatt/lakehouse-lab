#!/usr/bin/env bash
# Runs the steps of cases.json on open-source Delta, inside a container without a network.
# Needs Docker. Not part of the app or the deploy.
#
#   tools/reality-check/run.sh            all cases, about 2 minutes. Updates tests/fixtures/spark
#   tools/reality-check/run.sh vacuum     only these cases. Leaves the fixtures alone
#
# Then `npm test` compares the engine with the result, and `npm run docs:reality` writes the report.
set -euo pipefail
cd "$(dirname "$0")/../.."

IMAGE='apache/spark:4.1.0-scala2.13-java17-python3-ubuntu@sha256:deaccd823f4bb2b6ed48443abd1ab35669bf9d6c226cf17098d6203182797252'
MAVEN='https://repo1.maven.org/maven2/io/delta'
CACHE="$PWD/node_modules/.cache/reality-check"

mkdir -p "$CACHE/jars"
rm -rf "$CACHE/out"

# fetch <path on Maven Central> <SHA-256>
fetch() {
  local file="$CACHE/jars/${1##*/}"
  [[ -f "$file" ]] || curl -fsSL -o "$file" "$MAVEN/$1"
  echo "$2  $file" | shasum -a 256 -c - >/dev/null || { rm -f "$file"; echo "Wrong checksum: $1" >&2; exit 1; }
}
fetch delta-spark_4.1_2.13/4.1.0/delta-spark_4.1_2.13-4.1.0.jar 9b05d7a82196ee1f1073733a45a2faae59161e52b86ae918fe6742fad6eaf036
fetch delta-storage/4.1.0/delta-storage-4.1.0.jar 6d0520ffcc35b582369f92c23fa24e14a5bb935cf6e31ed7f47c5046ae17cb25

container=$(docker create --network none --hostname localhost --memory 2500m \
  --volume "$PWD/tools/reality-check:/check:ro" \
  --volume "$CACHE/jars:/jars:ro" \
  "$IMAGE" /opt/spark/bin/spark-submit \
  --master 'local[4]' \
  --driver-memory 1200m \
  --driver-class-path '/jars/*' \
  --conf spark.sql.extensions=io.delta.sql.DeltaSparkSessionExtension \
  --conf spark.sql.catalog.spark_catalog=org.apache.spark.sql.delta.catalog.DeltaCatalog \
  --conf spark.sql.shuffle.partitions=4 \
  --conf spark.sql.sources.parallelPartitionDiscovery.parallelism=4 \
  --conf spark.databricks.delta.snapshotPartitions=2 \
  --conf spark.ui.enabled=false \
  /check/spark_side.py /check/cases.json /tmp/out "$@")
trap 'docker rm --force "$container" >/dev/null' EXIT

docker start --attach "$container"
docker cp --quiet "$container:/tmp/out" "$CACHE/out"
echo "Logs saved in $CACHE/out"

if [[ $# -eq 0 ]]; then
  cp "$CACHE"/out/*.json tests/fixtures/spark/
  cp "$CACHE/out/vectors/_delta_log/00000000000000000010.checkpoint.parquet" tests/fixtures/spark/vectors.10.checkpoint.parquet
  echo "Updated tests/fixtures/spark"
fi
