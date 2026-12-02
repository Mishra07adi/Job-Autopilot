// quota.ts
//
// Daily apply-quota enforcement per platform, backed by PortalSession.appliesToday /
// appliesDate. This is the second leg of the module-5 safety design (alongside the
// circuit breaker): even when a platform is healthy and not in cooldown, we still
// hard-cap how many apply/search actions it gets per day and spread them out with
// jitter rather than bursting -- see jitterDelayMs() / pickJitteredTimes() used by
// the scheduler in index.ts.
import { prisma } from "./db.js";
import type { Platform } from "./browser-session.js";
import { ensurePortalSession } from "./circuit-breaker.js";

function todayStr(): string {
  // yyyy-mm-dd, local time -- matches the PortalSession.appliesDate convention.
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDailyApplyMax(): number {
  const raw = process.env.DAILY_APPLY_MAX;
  const parsed = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 8; // conservative default
}

export interface QuotaCheck {
  allowed: boolean;
  appliesToday: number;
  max: number;
}

/**
 * Checks (and resets, if the date rolled over) PortalSession.appliesToday for a
 * platform WITHOUT incrementing it. Use this for a dry-run check before deciding
 * whether to even attempt a search/apply action.
 */
export async function checkDailyQuota(platform: Platform): Promise<QuotaCheck> {
  const max = getDailyApplyMax();
  const session = await ensurePortalSession(platform);
  const today = todayStr();

  if (session.appliesDate !== today) {
    // Date rolled over since we last touched this platform -- reset the counter.
    const updated = await prisma.portalSession.update({
      where: { platform },
      data: { appliesToday: 0, appliesDate: today },
    });
    return { allowed: updated.appliesToday < max, appliesToday: updated.appliesToday, max };
  }

  return { allowed: session.appliesToday < max, appliesToday: session.appliesToday, max };
}

/**
 * Atomically checks-and-increments the daily apply counter for a platform. Returns
 * allowed=false (without incrementing) if the quota is already exhausted for today.
 * Callers MUST call this immediately before an actual apply attempt (not before a
 * search), and must hard-stop if allowed is false.
 */
export async function consumeDailyQuota(platform: Platform): Promise<QuotaCheck> {
  const max = getDailyApplyMax();
  const today = todayStr();
  await ensurePortalSession(platform); // make sure the row exists before anything below

  // Idempotent day-rollover reset. A conditional updateMany rather than an
  // unconditional update: if two callers both notice the date rolled over, both
  // writing appliesToday=0/appliesDate=today is harmless (same end state), but
  // gating on `appliesDate: { not: today }` means a caller that's already caught up
  // doesn't stomp a concurrent increment that landed first.
  //
  // appliesDate is nullable (a freshly created PortalSession row has never applied,
  // so it starts at null) -- SQL's `<> 'today'` does NOT match NULL (NULL comparisons
  // are never true), so `{ not: today }` alone silently fails to match a brand-new
  // row and appliesDate would stay null forever, which then fails to match the
  // `appliesDate: today` filter in the increment step below too, permanently
  // reporting the quota as exhausted. OR-in the null case explicitly. Caught by the
  // quota tests in tests/circuit-breaker-and-quota.test.ts.
  await prisma.portalSession.updateMany({
    where: { platform, OR: [{ appliesDate: null }, { appliesDate: { not: today } }] },
    data: { appliesToday: 0, appliesDate: today },
  });

  // Atomic check-and-increment: the WHERE clause (appliesToday < max) is evaluated
  // by the database at the moment this single UPDATE statement runs, not from a
  // value read earlier in this function -- this is the same optimistic-claim shape
  // as claimNextTask() in queue.ts, which is the one place this codebase already
  // got this pattern right. Two concurrent callers can no longer both read "7" and
  // both write "8"; only one UPDATE can match-and-increment past any given count.
  const result = await prisma.portalSession.updateMany({
    where: { platform, appliesDate: today, appliesToday: { lt: max } },
    data: { appliesToday: { increment: 1 } },
  });

  const current = await prisma.portalSession.findUniqueOrThrow({ where: { platform } });

  if (result.count === 0) {
    console.log(
      `[quota] ${platform} has hit its daily apply max (${current.appliesToday}/${max}). Hard-stopping further applies today.`,
    );
    return { allowed: false, appliesToday: current.appliesToday, max };
  }

  console.log(`[quota] ${platform} apply ${current.appliesToday}/${max} for ${today}.`);
  return { allowed: true, appliesToday: current.appliesToday, max };
}

/** Random delay in ms, used to spread apply attempts across the day instead of bursting. */
export function jitterDelayMs(minMs: number, maxMs: number): number {
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}
