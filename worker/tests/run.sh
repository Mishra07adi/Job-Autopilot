#!/bin/bash
# worker/tests/run.sh
#
# Runs the worker's test suite against a throwaway SQLite file, never the real
# dev.db — circuit-breaker/quota tests write cooldowns and apply counters onto
# PortalSession rows, and doing that against the real "linkedin"/"naukri" rows
# would corrupt the actual system's state (e.g. leave a fake far-future cooldown
# in place). Creates a fresh temp db, pushes the schema onto it (no migration
# history needed for a throwaway test db), runs the tests, then deletes it —
# success or failure.
set -e

TMP_DB="$(mktemp -t job-autopilot-worker-test).db"
rm -f "$TMP_DB" # mktemp creates the file; prisma db push wants to create it itself
export DATABASE_URL="file:${TMP_DB}"

cleanup() {
  rm -f "$TMP_DB"
}
trap cleanup EXIT

npx prisma db push --accept-data-loss

# --test-concurrency=1: these tests share a single PortalSession row (only
# "linkedin"/"naukri" exist as platform values) and reset/mutate it at the start of
# each test, so running top-level tests concurrently would have them stomp on each
# other's state. Forced sequential regardless of the test runner's default.
npx tsx --test --test-concurrency=1 tests/*.test.ts
