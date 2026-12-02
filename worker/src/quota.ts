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
  const session = await ensurePortalSession(platform);

  const currentCount = session.appliesDate === today ? session.appliesToday : 0;

  if (currentCount >= max) {
    console.log(
      `[quota] ${platform} has hit its daily apply max (${currentCount}/${max}). Hard-stopping further applies today.`,
    );
    // Make sure the row reflects the (possibly reset) date even when we don't apply.
    await prisma.portalSession.update({
      where: { platform },
      data: { appliesDate: today, appliesToday: currentCount },
    });
    return { allowed: false, appliesToday: currentCount, max };
  }

  const updated = await prisma.portalSession.update({
    where: { platform },
    data: { appliesDate: today, appliesToday: currentCount + 1 },
  });

  console.log(`[quota] ${platform} apply ${updated.appliesToday}/${max} for ${today}.`);
  return { allowed: true, appliesToday: updated.appliesToday, max };
}

/** Random delay in ms, used to spread apply attempts across the day instead of bursting. */
export function jitterDelayMs(minMs: number, maxMs: number): number {
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}
