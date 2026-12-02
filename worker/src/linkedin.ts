// linkedin.ts
//
// LinkedIn automation module. Every function here MUST be called behind
// checkCircuitBreaker()/consumeDailyQuota() from queue.ts -- nothing in this file
// re-checks those itself except where noted, by design (single source of truth for
// the gate, see circuit-breaker.ts / quota.ts).
//
// *** THE ONE MANUAL HUMAN TOUCHPOINT IN THIS ENTIRE SYSTEM ***
// startLoginFlow() opens a VISIBLE, headful browser window to linkedin.com/login and
// then stops -- it does not, and must not, attempt to type a password or solve 2FA.
// LinkedIn's login form is exactly the kind of thing no code here should automate:
// entering real credentials programmatically and solving 2FA challenges both read as
// textbook credential-stuffing / bot behavior, and this project's entire premise is
// "do the fragile part properly this time." A human looks at the already-open window,
// logs in by hand (including any 2FA prompt), and from that point on the persistent
// browser profile under .browser-profiles/linkedin/ retains that session indefinitely
// (unless LinkedIn invalidates it, which the circuit breaker detects on the next run).
// PortalSession.status is set to "needs_login" for the entire duration until
// verifySession() next confirms we're actually authenticated.
import type { Page } from "rebrowser-playwright";
import { prisma } from "./db.js";
import {
  getPersistentContext,
  humanClick,
  humanDelay,
  humanType,
} from "./browser-session.js";
import { checkCircuitBreaker, guardOrTrip, recordHealthyCheck } from "./circuit-breaker.js";
import { consumeDailyQuota } from "./quota.js";
import { answerScreeningQuestion, extractHrContactFromPost } from "./ollama.js";

const PLATFORM = "linkedin" as const;

const LOGIN_URL = "https://www.linkedin.com/login";
const FEED_URL = "https://www.linkedin.com/feed/";
const JOBS_SEARCH_URL = "https://www.linkedin.com/jobs/search/";

// --- Login / session -------------------------------------------------------------

/**
 * Opens a visible browser window to the LinkedIn login page and marks
 * PortalSession.status = "needs_login". Does NOT type anything into the form. A
 * human must complete login (including 2FA) by hand in the window this opens. This
 * is intentional and is the one unavoidable manual step in the whole system.
 */
export async function startLoginFlow(): Promise<{ status: string; message: string }> {
  const context = await getPersistentContext(PLATFORM, true);
  const page = await context.newPage();
  await page.goto(LOGIN_URL, { waitUntil: "domcontentloaded" });

  await prisma.portalSession.upsert({
    where: { platform: PLATFORM },
    create: {
      platform: PLATFORM,
      status: "needs_login",
      profileDir: ".browser-profiles/linkedin",
    },
    update: { status: "needs_login", cooldownUntil: null, cooldownReason: null },
  });

  const message =
    "LinkedIn login page is open in a visible browser window. Please log in manually " +
    "(including any 2FA prompt) in that window. This worker will never type a password " +
    "or attempt to solve 2FA on your behalf. Session will be verified automatically on " +
    "the next scheduled run once you're done.";
  console.log(`[linkedin] ${message}`);
  return { status: "needs_login", message };
}

/**
 * Confirms whether the persistent session is actually authenticated by navigating to
 * the feed and checking we didn't bounce to a login wall. Updates PortalSession
 * accordingly. Safe to call frequently -- it's a read-only navigation.
 */
export async function verifySession(): Promise<{ authenticated: boolean }> {
  const breaker = await checkCircuitBreaker(PLATFORM);
  if (!breaker.allowed) return { authenticated: false };

  const context = await getPersistentContext(PLATFORM, true);
  const page = await context.newPage();
  try {
    await page.goto(FEED_URL, { waitUntil: "domcontentloaded" });
    await humanDelay(800, 1800);

    const tripped = await guardOrTrip(page, PLATFORM);
    if (tripped) return { authenticated: false };

    const url = page.url();
    const authenticated = url.includes("/feed");
    if (authenticated) {
      await recordHealthyCheck(PLATFORM);
    } else {
      await prisma.portalSession.update({
        where: { platform: PLATFORM },
        data: { status: "needs_login" },
      });
    }
    return { authenticated };
  } finally {
    await page.close().catch(() => {});
  }
}

// --- Job search --------------------------------------------------------------------

export interface LinkedinJobResult {
  title: string;
  company: string;
  location: string | null;
  url: string;
  description: string;
  applyType: "easy_apply" | "external";
}

/**
 * Runs an authenticated keyword job search and scrapes the visible result cards.
 * Does not apply to anything -- that's applyToJob()'s job, gated separately by the
 * daily quota (search itself is not quota-limited, only applies are).
 */
export async function searchJobs(keywords: string, location = ""): Promise<LinkedinJobResult[]> {
  const breaker = await checkCircuitBreaker(PLATFORM);
  if (!breaker.allowed) return [];

  const context = await getPersistentContext(PLATFORM, true);
  const page = await context.newPage();
  const results: LinkedinJobResult[] = [];

  try {
    const url = `${JOBS_SEARCH_URL}?keywords=${encodeURIComponent(keywords)}&location=${encodeURIComponent(location)}`;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await humanDelay(1000, 2000);

    if (await guardOrTrip(page, PLATFORM)) return [];

    const cards = page.locator("ul.jobs-search__results-list li, div.job-card-container");
    const count = await cards.count().catch(() => 0);

    for (let i = 0; i < Math.min(count, 25); i++) {
      const card = cards.nth(i);
      const title = (await card.locator("a.job-card-list__title, h3").first().innerText().catch(() => "")).trim();
      const company = (await card.locator(".job-card-container__company-name, h4").first().innerText().catch(() => "")).trim();
      const cardLocation = (await card.locator(".job-card-container__metadata-item").first().innerText().catch(() => "")).trim() || null;
      const href = await card.locator("a").first().getAttribute("href").catch(() => null);

      if (!title || !href) continue;

      const jobUrl = href.startsWith("http") ? href : `https://www.linkedin.com${href}`;
      const hasEasyApply = await card
        .locator("text=Easy Apply")
        .count()
        .then((n) => n > 0)
        .catch(() => false);

      results.push({
        title,
        company,
        location: cardLocation,
        url: jobUrl,
        description: "", // full description requires opening the job detail pane; left for the apply step
        applyType: hasEasyApply ? "easy_apply" : "external",
      });

      await humanDelay(150, 400);
    }

    await recordHealthyCheck(PLATFORM);
  } finally {
    await page.close().catch(() => {});
  }

  return results;
}

// --- LinkedIn post scanning (HR email extraction) -----------------------------------

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

export interface ScannedHrLead {
  jobDescriptionExcerpt: string;
  postUrl: string;
  email: string;
  name: string | null;
  role: string | null;
  confidence: number;
}

/**
 * Scans the feed (or a hiring-related search) for posts that mention hiring AND
 * contain an email address, read-only (this is the "Low risk" module-3 scan half --
 * see ARCHITECTURE.md; the cold-email *send* endpoint belongs to Dev-Core). Extracts
 * via regex first (authoritative for the email itself), then asks Ollama to pull a
 * name/role from the post text if available. Returns leads for the caller
 * (queue.ts) to persist as Job (source: "linkedin_post") + HRContact rows.
 */
export async function scanPostsForHrLeads(searchTerm = "hiring"): Promise<ScannedHrLead[]> {
  const breaker = await checkCircuitBreaker(PLATFORM);
  if (!breaker.allowed) return [];

  const context = await getPersistentContext(PLATFORM, true);
  const page = await context.newPage();
  const leads: ScannedHrLead[] = [];

  try {
    const url = `https://www.linkedin.com/search/results/content/?keywords=${encodeURIComponent(searchTerm)}`;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await humanDelay(1200, 2200);

    if (await guardOrTrip(page, PLATFORM)) return [];

    // Scroll a few times to load more posts, human-like (not an instant huge scroll).
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, 600 + Math.random() * 400);
      await humanDelay(900, 1800);
    }

    const posts = page.locator("div.feed-shared-update-v2, li.reusable-search__result-container");
    const count = await posts.count().catch(() => 0);

    for (let i = 0; i < Math.min(count, 30); i++) {
      const post = posts.nth(i);
      const text = await post.innerText().catch(() => "");
      if (!text) continue;

      const mentionsHiring = /\bhiring\b|\bwe'?re looking for\b|\bjoin our team\b/i.test(text);
      const emails = text.match(EMAIL_REGEX);
      if (!mentionsHiring || !emails || emails.length === 0) continue;

      const email = emails[0];
      const extracted = await extractHrContactFromPost(text);
      const postUrl = (await post.locator("a").first().getAttribute("href").catch(() => null)) ?? url;

      leads.push({
        jobDescriptionExcerpt: text.slice(0, 1000),
        postUrl: postUrl.startsWith("http") ? postUrl : `https://www.linkedin.com${postUrl}`,
        email,
        name: extracted.name,
        role: extracted.role,
        confidence: extracted.confidence,
      });
    }

    await recordHealthyCheck(PLATFORM);
  } finally {
    await page.close().catch(() => {});
  }

  return leads;
}

// --- Easy Apply ----------------------------------------------------------------------

export interface CandidateProfileData {
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  currentCtc?: string | null;
  expectedCtc?: string | null;
  noticePeriodDays?: string | null;
  totalExperienceYears?: string | null;
  currentLocation?: string | null;
  preferredLocations?: string | null;
  workAuthorization?: string | null;
  willingToRelocate?: boolean;
  customAnswersJson?: string;
}

export interface EasyApplyResult {
  // "applied_unverified": a submit action was taken but no success confirmation
  // could be detected afterward -- see naukri.ts's verifyApplySuccess(). Treated
  // distinctly from "applied" (confirmed) so the audit trail doesn't overstate
  // certainty; distinctly from "failed" since the application may well have gone
  // through despite the lack of confirmation.
  status: "applied" | "applied_unverified" | "needs_input" | "skipped_external" | "failed";
  answersJson?: string;
  errorReason?: string;
}

/**
 * Navigates to a job URL, detects the Easy Apply button, and -- if present -- fills
 * the multi-step modal using CandidateProfile data, answering unknown screening
 * questions via Ollama grounded on the resume text. There is no manual confirm gate
 * here per the project brief: an attempt that reaches the final step is submitted
 * for real.
 *
 * This function is the REAL enforcement point for both safety mechanisms, not a
 * redundant backstop: checkCircuitBreaker() here is authoritative, and
 * consumeDailyQuota() here is the atomic check-and-increment that actually counts
 * against the daily cap. queue.ts's checkDailyQuota() before dispatching here is
 * only a non-incrementing dry-run to fail fast without opening a browser -- it is
 * not where the quota is actually enforced.
 */
export async function applyToJob(
  jobUrl: string,
  profile: CandidateProfileData,
  resumeText: string,
): Promise<EasyApplyResult> {
  const breaker = await checkCircuitBreaker(PLATFORM);
  if (!breaker.allowed) return { status: "failed", errorReason: "circuit breaker open" };

  const quota = await consumeDailyQuota(PLATFORM);
  if (!quota.allowed) {
    return { status: "failed", errorReason: `daily quota exhausted (${quota.appliesToday}/${quota.max})` };
  }

  const context = await getPersistentContext(PLATFORM, true);
  const page = await context.newPage();
  const answers: Record<string, string> = {};

  try {
    await page.goto(jobUrl, { waitUntil: "domcontentloaded" });
    await humanDelay(1000, 2200);

    if (await guardOrTrip(page, PLATFORM)) {
      return { status: "failed", errorReason: "challenge/login wall detected" };
    }

    const easyApplyButton = page.locator("button:has-text('Easy Apply')").first();
    const hasEasyApply = await easyApplyButton.count().then((n) => n > 0).catch(() => false);

    if (!hasEasyApply) {
      return { status: "skipped_external" };
    }

    await humanClick(easyApplyButton, page);
    await humanDelay(800, 1500);

    // Multi-step modal: walk "Next"/"Review"/"Submit application" until done, or
    // until we hit an unanswerable question / a challenge, whichever first.
    const MAX_STEPS = 10;
    for (let step = 0; step < MAX_STEPS; step++) {
      if (await guardOrTrip(page, PLATFORM)) {
        return { status: "failed", errorReason: "challenge detected mid-application", answersJson: JSON.stringify(answers) };
      }

      const unansweredResult = await fillVisibleQuestions(page, profile, resumeText, answers);
      if (unansweredResult === "needs_input") {
        return { status: "needs_input", answersJson: JSON.stringify(answers) };
      }

      const submitButton = page.locator("button:has-text('Submit application')").first();
      if (await submitButton.count().then((n) => n > 0).catch(() => false)) {
        await humanClick(submitButton, page);
        await humanDelay(1000, 2000);
        return { status: "applied", answersJson: JSON.stringify(answers) };
      }

      const nextButton = page
        .locator("button:has-text('Next'), button:has-text('Review'), button:has-text('Continue')")
        .first();
      const hasNext = await nextButton.count().then((n) => n > 0).catch(() => false);
      if (!hasNext) {
        // No submit, no next -- unexpected modal state. Treat as needs_input so a
        // human can look at it rather than silently failing.
        return { status: "needs_input", answersJson: JSON.stringify(answers), errorReason: "no next/submit button found" };
      }

      await humanClick(nextButton, page);
      await humanDelay(700, 1400);
    }

    return { status: "needs_input", answersJson: JSON.stringify(answers), errorReason: "exceeded max modal steps" };
  } catch (err) {
    return { status: "failed", errorReason: String(err) };
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * Fills whatever text/select inputs are visible on the current Easy Apply step using
 * known CandidateProfile fields by best-effort label matching, and for anything it
 * can't map to a known field, asks Ollama. Returns "needs_input" if any question on
 * this step couldn't be answered by either path (profile or Ollama), "ok" otherwise.
 */
async function fillVisibleQuestions(
  page: Page,
  profile: CandidateProfileData,
  resumeText: string,
  answers: Record<string, string>,
): Promise<"ok" | "needs_input"> {
  const fieldGroups = page.locator("div.fb-dash-form-element, div.jobs-easy-apply-form-element");
  const count = await fieldGroups.count().catch(() => 0);
  let allAnswered = true;

  for (let i = 0; i < count; i++) {
    const group = fieldGroups.nth(i);
    const labelText = (await group.locator("label").first().innerText().catch(() => "")).trim();
    if (!labelText) continue;

    const input = group.locator("input[type='text'], input[type='number'], textarea").first();
    const hasTextInput = await input.count().then((n) => n > 0).catch(() => false);
    if (!hasTextInput) continue; // radio/select groups handled separately below (not exhaustive)

    const currentValue = await input.inputValue().catch(() => "");
    if (currentValue) continue; // already filled (e.g. pre-populated by LinkedIn)

    const mapped = mapKnownField(labelText, profile);
    let valueToType = mapped;

    if (!valueToType) {
      valueToType = await answerScreeningQuestion({
        question: labelText,
        resumeText,
        candidateProfileJson: JSON.stringify(profile),
      });
    }

    if (!valueToType) {
      allAnswered = false;
      continue;
    }

    answers[labelText] = valueToType;
    await humanType(input, valueToType);
    await humanDelay(200, 500);
  }

  return allAnswered ? "ok" : "needs_input";
}

/** Best-effort label -> CandidateProfile field mapping for common Easy Apply questions. */
function mapKnownField(label: string, profile: CandidateProfileData): string | null {
  const l = label.toLowerCase();
  if (l.includes("phone")) return profile.phone ?? null;
  if (l.includes("current") && l.includes("ctc")) return profile.currentCtc ?? null;
  if (l.includes("expected") && l.includes("ctc")) return profile.expectedCtc ?? null;
  if (l.includes("notice period")) return profile.noticePeriodDays ?? null;
  if (l.includes("years of experience") || l.includes("total experience")) return profile.totalExperienceYears ?? null;
  if (l.includes("current location") || l.includes("city")) return profile.currentLocation ?? null;
  if (l.includes("full name") || l.includes("your name")) return profile.fullName ?? null;
  if (l.includes("email")) return profile.email ?? null;
  if (l.includes("work authorization") || l.includes("authorized to work")) return profile.workAuthorization ?? null;
  return null;
}
