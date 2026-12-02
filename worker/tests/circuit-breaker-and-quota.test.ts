// tests/circuit-breaker-and-quota.test.ts
//
// Covers the two safety mechanisms flagged by code review as having zero
// regression protection: circuit-breaker.ts (cooldown gating) and quota.ts
// (daily apply cap). Run via `npm test` (worker/tests/run.sh), which points
// DATABASE_URL at a fresh throwaway SQLite file before importing anything —
// never the real dev.db. See run.sh for why that isolation matters.
import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../src/db.js";
import {
  checkCircuitBreaker,
  tripCircuitBreaker,
  ensurePortalSession,
} from "../src/circuit-breaker.js";
import { checkDailyQuota, consumeDailyQuota, getDailyApplyMax } from "../src/quota.js";

const PLATFORM = "linkedin" as const;

async function resetPlatformRow() {
  await prisma.portalSession.deleteMany({ where: { platform: PLATFORM } });
}

test("checkCircuitBreaker allows when no PortalSession row exists yet (creates a disconnected one)", async () => {
  await resetPlatformRow();
  const result = await checkCircuitBreaker(PLATFORM);
  assert.equal(result.allowed, true);
  const session = await prisma.portalSession.findUnique({ where: { platform: PLATFORM } });
  assert.equal(session?.status, "disconnected");
});

test("tripCircuitBreaker sets a cooldown in the future, and checkCircuitBreaker then blocks", async () => {
  await resetPlatformRow();
  await ensurePortalSession(PLATFORM);
  await tripCircuitBreaker(PLATFORM, "waf_block");

  const session = await prisma.portalSession.findUnique({ where: { platform: PLATFORM } });
  assert.ok(session?.cooldownUntil, "cooldownUntil should be set");
  assert.ok(session!.cooldownUntil!.getTime() > Date.now(), "cooldown should be in the future");
  assert.equal(session?.cooldownReason, "waf_block");
  assert.equal(session?.status, "paused");

  const result = await checkCircuitBreaker(PLATFORM);
  assert.equal(result.allowed, false);
  assert.match(result.reason ?? "", /cooldown active/);
});

test("checkCircuitBreaker allows again once the cooldown is in the past", async () => {
  await resetPlatformRow();
  await prisma.portalSession.create({
    data: {
      platform: PLATFORM,
      status: "paused",
      profileDir: ".browser-profiles/linkedin",
      cooldownUntil: new Date(Date.now() - 60_000), // one minute ago
      cooldownReason: "waf_block",
    },
  });

  const result = await checkCircuitBreaker(PLATFORM);
  assert.equal(result.allowed, true);
});

test("tripCircuitBreaker with reason 'needs_login' sets status needs_login (not paused)", async () => {
  await resetPlatformRow();
  await ensurePortalSession(PLATFORM);
  await tripCircuitBreaker(PLATFORM, "needs_login");

  const session = await prisma.portalSession.findUnique({ where: { platform: PLATFORM } });
  assert.equal(session?.status, "needs_login");
});

test("checkDailyQuota allows and reports 0/max for a fresh platform", async () => {
  await resetPlatformRow();
  const result = await checkDailyQuota(PLATFORM);
  assert.equal(result.allowed, true);
  assert.equal(result.appliesToday, 0);
  assert.equal(result.max, getDailyApplyMax());
});

test("consumeDailyQuota increments exactly once per call and blocks at the max without incrementing further", async () => {
  await resetPlatformRow();
  const max = getDailyApplyMax();

  let last;
  for (let i = 0; i < max; i++) {
    last = await consumeDailyQuota(PLATFORM);
    assert.equal(last.allowed, true);
    assert.equal(last.appliesToday, i + 1);
  }

  // Now at exactly max — the next call must be blocked and must NOT increment further.
  const blocked = await consumeDailyQuota(PLATFORM);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.appliesToday, max, "blocked call must not have incremented past max");

  // Calling it again should still report the same count, not drift upward.
  const blockedAgain = await consumeDailyQuota(PLATFORM);
  assert.equal(blockedAgain.allowed, false);
  assert.equal(blockedAgain.appliesToday, max);
});

test("consumeDailyQuota resets appliesToday to 0 when the date has rolled over", async () => {
  await resetPlatformRow();
  await prisma.portalSession.create({
    data: {
      platform: PLATFORM,
      status: "connected",
      profileDir: ".browser-profiles/linkedin",
      appliesToday: getDailyApplyMax(), // yesterday's count, already maxed out
      appliesDate: "2000-01-01", // guaranteed to be "yesterday" relative to any real test run
    },
  });

  const result = await consumeDailyQuota(PLATFORM);
  // A stale maxed-out count from a previous day must not carry over and block today.
  assert.equal(result.allowed, true);
  assert.equal(result.appliesToday, 1, "should reset to 0 then increment to 1, not inherit yesterday's count");

  const session = await prisma.portalSession.findUnique({ where: { platform: PLATFORM } });
  // Must match quota.ts's todayStr(), which uses LOCAL date components, not
  // toISOString() (UTC) -- those two can disagree for part of the day depending
  // on timezone offset, which is exactly what made this assertion flaky.
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  assert.equal(session?.appliesDate, today);
});

test("concurrent consumeDailyQuota calls never exceed the max (atomic increment, not read-then-write)", async () => {
  await resetPlatformRow();
  const max = getDailyApplyMax();

  // Fire more concurrent calls than the max allows. With a non-atomic read-then-write
  // implementation, concurrent callers could all read the same stale count and all
  // succeed, overshooting the cap. With the atomic conditional-update implementation,
  // at most `max` calls can ever succeed regardless of how many race.
  const attempts = max + 5;
  const results = await Promise.all(
    Array.from({ length: attempts }, () => consumeDailyQuota(PLATFORM))
  );

  const allowedCount = results.filter((r) => r.allowed).length;
  assert.equal(allowedCount, max, `exactly ${max} of ${attempts} concurrent attempts should be allowed`);

  const session = await prisma.portalSession.findUnique({ where: { platform: PLATFORM } });
  assert.equal(session?.appliesToday, max, "final stored count must not exceed max");
});

test.after(async () => {
  await resetPlatformRow();
  await prisma.$disconnect();
});
