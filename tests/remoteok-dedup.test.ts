// tests/remoteok-dedup.test.ts
// Covers RemoteOK dedup logic: jobs are deduplicated by company+title per
// resume (case/whitespace insensitive), both against already-saved Job rows
// and within a single fetch batch.

import assert from "node:assert";
import { test } from "node:test";
import { dedupKey, dedupeJobs } from "../app/lib/remoteok";

test("dedupKey normalizes case and surrounding whitespace", () => {
  const a = dedupKey("Acme Corp", "Senior Engineer");
  const b = dedupKey("  acme corp  ", "SENIOR ENGINEER");
  assert.equal(a, b);
});

test("dedupKey distinguishes different company/title pairs", () => {
  const a = dedupKey("Acme Corp", "Senior Engineer");
  const b = dedupKey("Acme Corp", "Junior Engineer");
  const c = dedupKey("Globex", "Senior Engineer");
  assert.notEqual(a, b);
  assert.notEqual(a, c);
});

test("dedupeJobs removes jobs matching an existing key set", () => {
  const existing = new Set([dedupKey("Acme Corp", "Senior Engineer")]);
  const candidates = [
    { company: "Acme Corp", title: "Senior Engineer", id: 1 },
    { company: "Globex", title: "Data Scientist", id: 2 },
  ];
  const result = dedupeJobs(candidates, existing);
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 2);
});

test("dedupeJobs removes duplicates within the same batch (not just against existing)", () => {
  const candidates = [
    { company: "Acme Corp", title: "Senior Engineer", id: 1 },
    { company: "acme corp", title: "senior engineer", id: 2 }, // same key, different case
    { company: "Globex", title: "Data Scientist", id: 3 },
  ];
  const result = dedupeJobs(candidates, new Set());
  assert.equal(result.length, 2, "case-insensitive duplicate within the batch should be dropped");
  assert.deepEqual(result.map((r) => r.id), [1, 3]);
});

test("dedupeJobs is a no-op when there are no duplicates", () => {
  const candidates = [
    { company: "Acme Corp", title: "Senior Engineer" },
    { company: "Globex", title: "Data Scientist" },
    { company: "Initech", title: "QA Lead" },
  ];
  const result = dedupeJobs(candidates, new Set());
  assert.equal(result.length, 3);
});

test("dedupeJobs returns an empty array when all candidates are duplicates", () => {
  const existing = new Set([
    dedupKey("Acme Corp", "Senior Engineer"),
    dedupKey("Globex", "Data Scientist"),
  ]);
  const candidates = [
    { company: "Acme Corp", title: "Senior Engineer" },
    { company: "Globex", title: "Data Scientist" },
  ];
  const result = dedupeJobs(candidates, existing);
  assert.equal(result.length, 0);
});
