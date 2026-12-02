// queue.ts
//
// The AutomationTask polling queue consumer (ARCHITECTURE.md: "the web app (or the
// worker's own 10 AM cron) inserts a row, the worker polls for status: 'pending'
// rows every ~10s, claims one, processes it, writes the result back"). No Redis,
// just SQLite rows -- intentionally simple for a personal project.
//
// Dispatch table by AutomationTask.type:
//   search_safe          -> NOT handled here. Per ARCHITECTURE.md module 2, safe
//                           job discovery (RemoteOK/RSS) is a Dev-Core/web-app
//                           concern. If a row of this type ever shows up in the
//                           queue, we mark it "skipped" with a clear resultJson
//                           rather than silently swallowing it or crashing.
//   search_linkedin      -> linkedin.searchJobs(), persists Job rows (source: linkedin_jobs)
//   search_naukri        -> naukri.searchJobs(), persists Job rows (source: naukri)
//   scan_linkedin_posts  -> linkedin.scanPostsForHrLeads(), persists Job (source:
//                           linkedin_post) + HRContact rows
//   apply                -> dispatches to linkedin.applyToJob() or naukri.applyToJob()
//                           based on task.platform, persists an ApplicationAttempt row
//   send_email           -> NOT handled here either -- Dev-Core owns the cold-email
//                           *send* endpoint per ARCHITECTURE.md module 3. Marked
//                           "skipped" with an explanatory resultJson if seen.
//   open_login           -> dispatches to linkedin.startLoginFlow()/naukri.startLoginFlow()
//                           based on task.platform. Opens a visible browser window;
//                           the human completes login by hand. Added during
//                           integration -- bridges POST /api/mcp (Connections page's
//                           Login button) to the already-built startLoginFlow().
//   verify_session        -> dispatches to linkedin.verifySession()/naukri.verifySession().
//                           Added during integration -- bridges POST /api/mcp
//                           (Connections page's Verify button).
//
// Every step also writes an AutomationRun row, independent of whether the parent
// task ultimately succeeds or fails, so there's an audit trail per step even for a
// task that fails partway through.
import { prisma } from "./db.js";
import * as linkedin from "./linkedin.js";
import * as naukri from "./naukri.js";
import { checkCircuitBreaker } from "./circuit-breaker.js";
import { checkDailyQuota } from "./quota.js";

const POLL_INTERVAL_MS = Number(process.env.QUEUE_POLL_INTERVAL_MS ?? 10_000);

let pollTimer: NodeJS.Timeout | null = null;
let processing = false;

async function logRun(taskId: number, step: string, status: "running" | "done" | "failed", details?: string) {
  await prisma.automationRun.create({
    data: { taskId, step, status, details },
  });
}

/** Atomically claims the oldest pending, due task (if any) by flipping it to "running". */
async function claimNextTask() {
  const now = new Date();
  const candidate = await prisma.automationTask.findFirst({
    where: { status: "pending", scheduledFor: { lte: now } },
    orderBy: { scheduledFor: "asc" },
  });
  if (!candidate) return null;

  // Optimistic claim: only succeeds if another poll tick hasn't already claimed it
  // (count() === 1 means our WHERE still matched status: "pending" at update time).
  const claimed = await prisma.automationTask.updateMany({
    where: { id: candidate.id, status: "pending" },
    data: { status: "running", attempts: { increment: 1 } },
  });
  if (claimed.count === 0) return null;

  return prisma.automationTask.findUnique({ where: { id: candidate.id } });
}

async function finishTask(taskId: number, status: "done" | "failed" | "skipped", resultJson: unknown) {
  await prisma.automationTask.update({
    where: { id: taskId },
    data: { status, resultJson: JSON.stringify(resultJson) },
  });
}

async function processTask(task: NonNullable<Awaited<ReturnType<typeof claimNextTask>>>) {
  await logRun(task.id, `dispatch:${task.type}`, "running", `platform=${task.platform ?? "n/a"}`);

  try {
    switch (task.type) {
      case "search_linkedin":
        await handleSearchLinkedin(task);
        break;
      case "search_naukri":
        await handleSearchNaukri(task);
        break;
      case "scan_linkedin_posts":
        await handleScanLinkedinPosts(task);
        break;
      case "apply":
        await handleApply(task);
        break;
      case "open_login":
        await handleOpenLogin(task);
        break;
      case "verify_session":
        await handleVerifySession(task);
        break;
      case "search_safe":
        await logRun(task.id, task.type, "done", "search_safe is owned by the web app / Dev-Core (module 2); nothing to do here.");
        await finishTask(task.id, "skipped", { reason: "search_safe is handled outside the worker" });
        break;
      case "send_email":
        await logRun(task.id, task.type, "done", "send_email is owned by Dev-Core's cold-email send endpoint; nothing to do here.");
        await finishTask(task.id, "skipped", { reason: "send_email is handled outside the worker" });
        break;
      default:
        await logRun(task.id, task.type, "failed", `unknown task type: ${task.type}`);
        await finishTask(task.id, "failed", { error: `unknown task type: ${task.type}` });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logRun(task.id, `dispatch:${task.type}`, "failed", message);
    await finishTask(task.id, "failed", { error: message });
  }
}

type Task = NonNullable<Awaited<ReturnType<typeof claimNextTask>>>;

function platformModule(platform: string | null) {
  if (platform === "linkedin") return linkedin;
  if (platform === "naukri") return naukri;
  return null;
}

async function handleOpenLogin(task: Task) {
  const mod = platformModule(task.platform);
  if (!mod) {
    await logRun(task.id, "open_login", "failed", `invalid platform: ${task.platform}`);
    await finishTask(task.id, "failed", { error: `invalid platform: ${task.platform}` });
    return;
  }

  // Deliberately NOT gated behind checkCircuitBreaker. Opening a login window is a
  // rare, human-initiated recovery action -- the opposite of the automated hammering
  // pattern the breaker exists to stop. Blocking it on a cooldown (especially a
  // needs_login cooldown, which this action exists specifically to resolve) would
  // make it impossible for a human to ever fix a paused session without just waiting
  // out the timer. Found live: clicking "Login" repeatedly after a needs_login trip
  // did nothing because this check used to block it every time.
  const result = await mod.startLoginFlow();
  await logRun(task.id, "open_login", "done", result.message);
  await finishTask(task.id, "done", result);
}

async function handleVerifySession(task: Task) {
  const mod = platformModule(task.platform);
  if (!mod) {
    await logRun(task.id, "verify_session", "failed", `invalid platform: ${task.platform}`);
    await finishTask(task.id, "failed", { error: `invalid platform: ${task.platform}` });
    return;
  }

  // verifySession() checks the breaker itself (see linkedin.ts/naukri.ts header
  // comments) since it's safe/read-only to call frequently; no need to duplicate here.
  const result = await mod.verifySession();
  await logRun(task.id, "verify_session", "done", `authenticated=${result.authenticated}`);
  await finishTask(task.id, "done", result);
}

async function handleSearchLinkedin(task: Task) {
  const payload = safeParseJson(task.payloadJson) as { keywords?: string; location?: string };
  const keywords = payload.keywords ?? "software engineer";

  const breaker = await checkCircuitBreaker("linkedin");
  if (!breaker.allowed) {
    await logRun(task.id, "search_linkedin", "failed", breaker.reason);
    await finishTask(task.id, "failed", { error: breaker.reason });
    return;
  }

  const jobs = await linkedin.searchJobs(keywords, payload.location ?? "");
  const resumeId = task.resumeId ?? (await getFallbackResumeId());

  let created = 0;
  if (resumeId) {
    for (const job of jobs) {
      const result = await upsertJobByUrl({
        resumeId,
        title: job.title,
        company: job.company,
        location: job.location,
        url: job.url,
        description: job.description,
        source: "linkedin_jobs",
        applyType: job.applyType,
      });
      if (result.created) created++;
    }
  }

  await logRun(task.id, "search_linkedin", "done", `found ${jobs.length} jobs, upserted ${created}`);
  await finishTask(task.id, "done", { found: jobs.length, upserted: created });
}

async function handleSearchNaukri(task: Task) {
  const payload = safeParseJson(task.payloadJson) as { keywords?: string; location?: string };
  const keywords = payload.keywords ?? "software engineer";

  const breaker = await checkCircuitBreaker("naukri");
  if (!breaker.allowed) {
    await logRun(task.id, "search_naukri", "failed", breaker.reason);
    await finishTask(task.id, "failed", { error: breaker.reason });
    return;
  }

  const jobs = await naukri.searchJobs(keywords, payload.location ?? "");
  const resumeId = task.resumeId ?? (await getFallbackResumeId());

  let created = 0;
  if (resumeId) {
    for (const job of jobs) {
      const result = await upsertJobByUrl({
        resumeId,
        title: job.title,
        company: job.company,
        location: job.location,
        url: job.url,
        description: job.description,
        source: "naukri",
        applyType: job.applyType,
      });
      if (result.created) created++;
    }
  }

  await logRun(task.id, "search_naukri", "done", `found ${jobs.length} jobs, upserted ${created}`);
  await finishTask(task.id, "done", { found: jobs.length, upserted: created });
}

async function handleScanLinkedinPosts(task: Task) {
  const payload = safeParseJson(task.payloadJson) as { searchTerm?: string };

  const breaker = await checkCircuitBreaker("linkedin");
  if (!breaker.allowed) {
    await logRun(task.id, "scan_linkedin_posts", "failed", breaker.reason);
    await finishTask(task.id, "failed", { error: breaker.reason });
    return;
  }

  const leads = await linkedin.scanPostsForHrLeads(payload.searchTerm ?? "hiring");
  const resumeId = task.resumeId ?? (await getFallbackResumeId());

  let created = 0;
  if (resumeId) {
    for (const lead of leads) {
      const job = await upsertJobByUrl({
        resumeId,
        title: "Hiring post (LinkedIn)",
        company: lead.name ?? "Unknown",
        location: null,
        url: lead.postUrl,
        description: lead.jobDescriptionExcerpt,
        source: "linkedin_post",
        applyType: "external",
      });

      await prisma.hRContact.create({
        data: {
          jobId: job.id,
          name: lead.name,
          email: lead.email,
          linkedinUrl: lead.postUrl,
          role: lead.role,
          source: "linkedin_post",
          confidence: lead.confidence,
        },
      });
      created++;
    }
  }

  await logRun(task.id, "scan_linkedin_posts", "done", `found ${leads.length} leads, created ${created}`);
  await finishTask(task.id, "done", { found: leads.length, created });
}

async function handleApply(task: Task) {
  const payload = safeParseJson(task.payloadJson) as { jobUrl?: string };
  const platform = task.platform;

  if (platform !== "linkedin" && platform !== "naukri") {
    await logRun(task.id, "apply", "failed", `apply task missing/invalid platform: ${platform}`);
    await finishTask(task.id, "failed", { error: `invalid platform: ${platform}` });
    return;
  }

  if (!task.jobId) {
    await logRun(task.id, "apply", "failed", "apply task missing jobId");
    await finishTask(task.id, "failed", { error: "missing jobId" });
    return;
  }

  const job = await prisma.job.findUnique({ where: { id: task.jobId } });
  if (!job) {
    await logRun(task.id, "apply", "failed", `job ${task.jobId} not found`);
    await finishTask(task.id, "failed", { error: `job ${task.jobId} not found` });
    return;
  }

  // NOTE: this is a non-incrementing dry-run check, purely so an exhausted quota
  // fails fast here instead of after opening a browser for nothing. It is NOT the
  // safety-load-bearing check -- linkedin.applyToJob()/naukri.applyToJob() each call
  // the atomic consumeDailyQuota() themselves immediately before actually applying,
  // and THAT is the real enforcement point. If this early check is ever removed as
  // "redundant", that's fine; if consumeDailyQuota() inside applyToJob is ever
  // removed instead, the daily cap silently stops being enforced -- don't do that.
  const quota = await checkDailyQuota(platform);
  if (!quota.allowed) {
    await logRun(task.id, "apply", "failed", `daily quota exhausted (${quota.appliesToday}/${quota.max})`);
    await finishTask(task.id, "failed", { error: "daily quota exhausted" });
    return;
  }

  const [candidateProfile, resume] = await Promise.all([
    prisma.candidateProfile.findFirst({ where: { resumeId: job.resumeId } }),
    prisma.resume.findUnique({ where: { id: job.resumeId } }),
  ]);

  const profileData = {
    fullName: candidateProfile?.fullName ?? null,
    email: candidateProfile?.email ?? null,
    phone: candidateProfile?.phone ?? null,
    currentCtc: candidateProfile?.currentCtc ?? null,
    expectedCtc: candidateProfile?.expectedCtc ?? null,
    noticePeriodDays: candidateProfile?.noticePeriodDays ?? null,
    totalExperienceYears: candidateProfile?.totalExperienceYears ?? null,
    currentLocation: candidateProfile?.currentLocation ?? null,
    preferredLocations: candidateProfile?.preferredLocations ?? null,
    workAuthorization: candidateProfile?.workAuthorization ?? null,
    willingToRelocate: candidateProfile?.willingToRelocate ?? true,
    customAnswersJson: candidateProfile?.customAnswersJson ?? "{}",
  };
  const resumeText = resume?.tailoredText || resume?.rawText || "";
  const jobUrl = payload.jobUrl ?? job.url;

  const result =
    platform === "linkedin"
      ? await linkedin.applyToJob(jobUrl, profileData, resumeText)
      : await naukri.applyToJob(jobUrl, profileData, resumeText);

  await prisma.applicationAttempt.create({
    data: {
      jobId: job.id,
      platform,
      applyType: job.applyType,
      status: result.status,
      answersJson: result.answersJson,
      errorReason: result.errorReason,
      appliedAt: result.status === "applied" ? new Date() : null,
    },
  });

  if (result.status === "applied") {
    await prisma.job.update({ where: { id: job.id }, data: { status: "applied" } });
  } else if (result.status === "failed") {
    await prisma.job.update({ where: { id: job.id }, data: { status: "failed" } });
  }

  await logRun(task.id, "apply", result.status === "failed" ? "failed" : "done", JSON.stringify(result));
  await finishTask(task.id, result.status === "failed" ? "failed" : "done", result);
}

async function getFallbackResumeId(): Promise<number | null> {
  const resume = await prisma.resume.findFirst({ orderBy: { createdAt: "desc" } });
  return resume?.id ?? null;
}

function safeParseJson(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * Job.url has no unique constraint in the shared schema (only `id` is @id), so we
 * can't use prisma's upsert() by url directly -- do a manual findFirst + create to
 * avoid inserting duplicate Job rows across repeated searches for the same listing.
 */
async function upsertJobByUrl(data: {
  resumeId: number;
  title: string;
  company: string;
  location: string | null;
  url: string;
  description: string;
  source: string;
  applyType: string | null;
}): Promise<{ id: number; created: boolean }> {
  const existing = await prisma.job.findFirst({ where: { url: data.url } });
  if (existing) return { id: existing.id, created: false };

  const created = await prisma.job.create({ data });
  return { id: created.id, created: true };
}

/** Single poll tick: claims at most one task and processes it to completion. */
export async function pollOnce(): Promise<void> {
  if (processing) return; // don't overlap ticks if a task is still running
  processing = true;
  try {
    const task = await claimNextTask();
    if (!task) return;
    console.log(`[queue] claimed task ${task.id} (${task.type}, platform=${task.platform ?? "n/a"})`);
    await processTask(task);
  } catch (err) {
    console.error("[queue] pollOnce threw:", err);
  } finally {
    processing = false;
  }
}

/** Starts the ~10s polling loop. Call once from index.ts. */
export function startQueueConsumer(): void {
  if (pollTimer) return;
  console.log(`[queue] starting consumer, polling every ${POLL_INTERVAL_MS}ms`);
  pollTimer = setInterval(() => {
    pollOnce().catch((err) => console.error("[queue] unexpected error in poll loop:", err));
  }, POLL_INTERVAL_MS);
}

export function stopQueueConsumer(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}
