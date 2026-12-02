// index.ts
//
// Worker process entry point. Two things run continuously for the life of this
// process (meant to be the `worker` app under pm2, per ARCHITECTURE.md's
// ecosystem.config.js):
//   1. The AutomationTask queue consumer (queue.ts), polling every ~10s.
//   2. A node-cron job at DAILY_CRON (default 10:00 AM daily) that inserts the
//      day's AutomationTask rows.
//
// Scheduler responsibilities, per the brief:
//   - search_safe (platform-agnostic RemoteOK/RSS discovery): left for Dev-Core to
//     handle however their own trigger works (either synchronously in the web app,
//     or by inserting their own AutomationTask row) -- ARCHITECTURE.md module 2 is
//     explicitly "Web app (worker-triggered via task)" and module ownership assigns
//     search_safe's actual work to Dev-Core, not this file. We do NOT insert a
//     search_safe task here, to avoid stepping on that ownership boundary; if
//     that's wrong and Dev-Core expects the worker's cron to kick it off, inserting
//     one more row below is a one-line change -- see the comment at insertion time.
//   - search_linkedin, scan_linkedin_posts, search_naukri: inserted directly by this
//     cron job, since the worker owns execution of all three.
//   - apply tasks are NOT inserted by the daily cron directly. They are expected to
//     already exist (created by the web app/Dev-Core once a Job is matched and the
//     user -- or an automated matching rule -- decides to apply), OR to be created
//     downstream as a side effect of today's searches once Dev-Core's matching
//     logic runs. What the scheduler DOES do is spread out when any apply tasks
//     that are already queued-but-not-yet-scheduled get released: see
//     jitterPendingApplyTasks() below, which pushes each pending "apply" task's
//     scheduledFor to a random point later in the day instead of letting the queue
//     consumer fire them all back-to-back the instant 10 AM hits.
import "dotenv/config";
import cron from "node-cron";
import { prisma } from "./db.js";
import { installShutdownHooks, shutdown } from "./browser-session.js";
import { pollOnce, startQueueConsumer } from "./queue.js";
import { jitterDelayMs } from "./quota.js";

const DAILY_CRON = process.env.DAILY_CRON ?? "0 10 * * *";

async function insertTaskIfNotAlreadyQueuedToday(type: string, platform: string | null, payload: Record<string, unknown>) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const existing = await prisma.automationTask.findFirst({
    where: {
      type,
      platform,
      createdAt: { gte: startOfDay },
      status: { in: ["pending", "running", "done"] },
    },
  });

  if (existing) {
    console.log(`[scheduler] ${type} (${platform ?? "n/a"}) already queued/run today (task ${existing.id}), skipping.`);
    return;
  }

  const task = await prisma.automationTask.create({
    data: { type, platform, payloadJson: JSON.stringify(payload) },
  });
  console.log(`[scheduler] inserted task ${task.id}: ${type} (${platform ?? "n/a"})`);
}

/**
 * Spreads out apply attempts across the rest of the day with jitter, rather than
 * letting the queue consumer fire every pending "apply" task back-to-back the
 * instant it sees them. Pushes scheduledFor forward for any "apply" task that's
 * still at its default (near-"now") schedule.
 */
async function jitterPendingApplyTasks() {
  const pendingApplies = await prisma.automationTask.findMany({
    where: { type: "apply", status: "pending" },
  });

  for (const task of pendingApplies) {
    // Spread across a 0-8 hour window from now so applies trickle out through the
    // working day instead of bursting all at once right after the 10 AM trigger.
    const delayMs = jitterDelayMs(5 * 60_000, 8 * 60 * 60_000);
    const scheduledFor = new Date(Date.now() + delayMs);
    await prisma.automationTask.update({
      where: { id: task.id },
      data: { scheduledFor },
    });
    console.log(`[scheduler] jittered apply task ${task.id} to ${scheduledFor.toISOString()}`);
  }
}

async function runDailySchedule() {
  console.log(`[scheduler] daily run starting at ${new Date().toISOString()}`);

  // search_safe: intentionally NOT inserted here. Per ARCHITECTURE.md module 2,
  // safe job discovery (RemoteOK/RSS) is a Dev-Core/web-app concern. If the queue
  // ever receives a search_safe row anyway (e.g. Dev-Core decides to route it
  // through AutomationTask too), queue.ts already handles it gracefully (marks it
  // "skipped" with a clear reason) rather than crashing -- see queue.ts.

  await insertTaskIfNotAlreadyQueuedToday("search_linkedin", "linkedin", { keywords: "software engineer" });
  await insertTaskIfNotAlreadyQueuedToday("scan_linkedin_posts", "linkedin", { searchTerm: "hiring" });
  await insertTaskIfNotAlreadyQueuedToday("search_naukri", "naukri", { keywords: "software engineer" });

  // Give any already-queued "apply" tasks (from today's searches or from the web
  // app) a jittered schedule across the day, rather than firing in a burst right
  // after this cron tick.
  await jitterPendingApplyTasks();

  console.log("[scheduler] daily run finished inserting tasks.");
}

async function main() {
  console.log("[worker] starting Job AutoPilot automation worker...");

  // Wire SIGTERM/SIGINT to a graceful browser-context shutdown FIRST, before
  // anything else runs. This is the fix for the exact failure mode that destroyed a
  // working LinkedIn login previously -- see browser-session.ts's header comment.
  installShutdownHooks();

  startQueueConsumer();
  // Run one immediate poll on boot so a restart doesn't wait a full interval before
  // picking up tasks that were already pending.
  await pollOnce();

  cron.schedule(DAILY_CRON, () => {
    runDailySchedule().catch((err) => console.error("[scheduler] runDailySchedule threw:", err));
  });

  console.log(`[worker] queue consumer running, daily cron scheduled for "${DAILY_CRON}".`);
}

main().catch((err) => {
  console.error("[worker] fatal error during startup:", err);
  shutdown().finally(() => process.exit(1));
});
