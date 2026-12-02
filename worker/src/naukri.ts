// naukri.ts
//
// Naukri automation module -- same shape as linkedin.ts (login, verify, search,
// apply), but written assuming the circuit breaker WILL trip here. Naukri's Akamai
// Bot Manager WAF outright blocked this exact profile in a prior attempt with a hard
// "Access Denied" page. That failure mode is specifically handled by
// detectChallengeOrLogin()'s WAF_BLOCK_PATTERNS in circuit-breaker.ts. Every function
// below checks the breaker before doing anything and calls guardOrTrip() immediately
// after any navigation, before touching the page further -- if Naukri blocks us, we
// want to find out in the very first `page.goto()` response and bail cleanly, not
// three steps into a form fill.
//
// *** MANUAL HUMAN TOUCHPOINT, SAME AS LINKEDIN ***
// startLoginFlow() opens a visible naukri.com login window and stops. No password is
// ever typed by this code. A human completes login by hand once; the persistent
// profile under .browser-profiles/naukri/ retains the session afterward.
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
import { answerScreeningQuestion } from "./ollama.js";
import type { CandidateProfileData, EasyApplyResult } from "./linkedin.js";

const PLATFORM = "naukri" as const;

const LOGIN_URL = "https://www.naukri.com/nlogin/login";
const HOME_URL = "https://www.naukri.com/mnjuser/homepage";
const SEARCH_URL = "https://www.naukri.com/jobs-in-india";

export async function startLoginFlow(): Promise<{ status: string; message: string }> {
  const context = await getPersistentContext(PLATFORM, true);
  const page = await context.newPage();

  await page.goto(LOGIN_URL, { waitUntil: "domcontentloaded" });

  // Even the login page itself can come back as an Akamai block page -- check
  // immediately rather than assuming the login URL is always safe to hit.
  // skipLoginWallCheck: true because we just navigated to the login page ON
  // PURPOSE -- without this, guardOrTrip's login-wall rule matches the login
  // URL we're intentionally sitting on and trips "needs_login" every single
  // time, regardless of whether a real block is present. Only still checking
  // for actual WAF/challenge patterns here, which remains meaningful.
  const tripped = await guardOrTrip(page, PLATFORM, { skipLoginWallCheck: true });

  if (!tripped) {
    await prisma.portalSession.upsert({
      where: { platform: PLATFORM },
      create: { platform: PLATFORM, status: "needs_login", profileDir: ".browser-profiles/naukri" },
      update: { status: "needs_login", cooldownUntil: null, cooldownReason: null },
    });
  }

  const message = tripped
    ? "Naukri appears to be blocking this profile (WAF/challenge detected on the login " +
      "page itself). Circuit breaker tripped; see PortalSession.cooldownReason. Not " +
      "attempting login right now."
    : "Naukri login page is open in a visible browser window. Please log in manually " +
      "in that window. This worker will never type a password on your behalf.";
  console.log(`[naukri] ${message}`);
  return { status: tripped ? "paused" : "needs_login", message };
}

export async function verifySession(): Promise<{ authenticated: boolean }> {
  const breaker = await checkCircuitBreaker(PLATFORM);
  if (!breaker.allowed) return { authenticated: false };

  const context = await getPersistentContext(PLATFORM, true);
  const page = await context.newPage();
  try {
    await page.goto(HOME_URL, { waitUntil: "domcontentloaded" });
    await humanDelay(800, 1800);

    if (await guardOrTrip(page, PLATFORM)) return { authenticated: false };

    const url = page.url();
    const authenticated = url.includes("/mnjuser/homepage");
    if (authenticated) {
      await recordHealthyCheck(PLATFORM);
    } else {
      await prisma.portalSession.update({ where: { platform: PLATFORM }, data: { status: "needs_login" } });
    }
    return { authenticated };
  } finally {
    await page.close().catch(() => {});
  }
}

export interface NaukriJobResult {
  title: string;
  company: string;
  location: string | null;
  url: string;
  description: string;
  applyType: "quick_apply" | "external";
}

export async function searchJobs(keywords: string, location = ""): Promise<NaukriJobResult[]> {
  const breaker = await checkCircuitBreaker(PLATFORM);
  if (!breaker.allowed) return [];

  const context = await getPersistentContext(PLATFORM, true);
  const page = await context.newPage();
  const results: NaukriJobResult[] = [];

  try {
    const slug = `${keywords}-jobs${location ? `-in-${location}` : "-in-india"}`
      .toLowerCase()
      .replace(/\s+/g, "-");
    await page.goto(`https://www.naukri.com/${encodeURIComponent(slug)}`, {
      waitUntil: "domcontentloaded",
    });
    await humanDelay(1000, 2200);

    if (await guardOrTrip(page, PLATFORM)) return [];

    const cards = page.locator("article.jobTuple, div.srp-jobtuple-wrapper");
    const count = await cards.count().catch(() => 0);

    for (let i = 0; i < Math.min(count, 25); i++) {
      const card = cards.nth(i);
      const title = (await card.locator("a.title").first().innerText().catch(() => "")).trim();
      const href = await card.locator("a.title").first().getAttribute("href").catch(() => null);
      const company = (await card.locator("a.subTitle, .comp-name").first().innerText().catch(() => "")).trim();
      const cardLocation = (await card.locator(".locationsContainer, .loc").first().innerText().catch(() => "")).trim() || null;

      if (!title || !href) continue;

      const hasQuickApply = await card
        .locator("text=Quick Apply")
        .count()
        .then((n) => n > 0)
        .catch(() => false);

      results.push({
        title,
        company,
        location: cardLocation,
        url: href.startsWith("http") ? href : `https://www.naukri.com${href}`,
        description: "",
        applyType: hasQuickApply ? "quick_apply" : "external",
      });

      await humanDelay(150, 400);
    }

    await recordHealthyCheck(PLATFORM);
  } finally {
    await page.close().catch(() => {});
  }

  return results;
}

/**
 * Navigates to a job URL and, if Quick Apply is present, fills + submits it. Given
 * the known Akamai block risk on Naukri, the breaker is checked both before
 * navigating AND immediately after (guardOrTrip), so a block encountered mid-flow
 * stops us before we attempt to interact with whatever page Akamai actually served.
 *
 * Same note as linkedin.ts's applyToJob: consumeDailyQuota() here is the real,
 * atomic enforcement point for the daily cap. queue.ts's checkDailyQuota() before
 * dispatching is only a non-incrementing dry-run / fail-fast optimization.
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
      return { status: "failed", errorReason: "WAF block or challenge detected on job page" };
    }

    const quickApplyButton = page.locator("button:has-text('Quick Apply'), button:has-text('Apply')").first();
    const hasQuickApply = await quickApplyButton.count().then((n) => n > 0).catch(() => false);

    if (!hasQuickApply) {
      return { status: "skipped_external" };
    }

    await humanClick(quickApplyButton, page);
    await humanDelay(800, 1600);

    if (await guardOrTrip(page, PLATFORM)) {
      return { status: "failed", errorReason: "WAF block or challenge detected after clicking apply", answersJson: JSON.stringify(answers) };
    }

    // Naukri's Quick Apply is usually single-step unless a chatbot-style screening
    // flow appears; handle both a plain confirm button and a short Q&A sequence.
    const MAX_STEPS = 6;
    for (let step = 0; step < MAX_STEPS; step++) {
      if (await guardOrTrip(page, PLATFORM)) {
        return { status: "failed", errorReason: "challenge detected mid-application", answersJson: JSON.stringify(answers) };
      }

      const unanswered = await fillVisibleQuestions(page, profile, resumeText, answers);
      if (unanswered === "needs_input") {
        return { status: "needs_input", answersJson: JSON.stringify(answers) };
      }

      const submitButton = page
        .locator("button:has-text('Submit'), button:has-text('Save and Continue'), button:has-text('Confirm')")
        .first();
      if (await submitButton.count().then((n) => n > 0).catch(() => false)) {
        await humanClick(submitButton, page);
        await humanDelay(1000, 2000);
        const confirmed = await verifyApplySuccess(page);
        return {
          status: confirmed ? "applied" : "applied_unverified",
          answersJson: JSON.stringify(answers),
          errorReason: confirmed
            ? undefined
            : "Clicked submit but no success confirmation (text or button-state change) was detected -- the application may or may not have actually gone through. Review manually.",
        };
      }

      // Nothing left to click and no question pending -- Naukri's single-click
      // apply (clicking Quick Apply above) may already have registered. Don't
      // assume it did: check for an actual success signal before claiming "applied".
      break;
    }

    const confirmed = await verifyApplySuccess(page);
    return {
      status: confirmed ? "applied" : "applied_unverified",
      answersJson: JSON.stringify(answers),
      errorReason: confirmed
        ? undefined
        : "No multi-step form appeared after Quick Apply, and no success confirmation was detected -- the application may or may not have actually gone through. Review manually.",
    };
  } catch (err) {
    return { status: "failed", errorReason: String(err) };
  } finally {
    await page.close().catch(() => {});
  }
}

const SUCCESS_TEXT_PATTERNS = [
  /applied successfully/i,
  /application (?:sent|submitted)/i,
  /you(?:'| ha)ve already applied/i,
];

/**
 * Best-effort check that a Quick Apply actually registered, rather than assuming
 * success just because we clicked a button and nothing threw (code review finding:
 * the previous version of this function returned "applied" unconditionally in this
 * position with no verification at all). Looks for success-confirmation text, or the
 * apply button itself having disappeared/changed state (e.g. now reading "Applied").
 * Returns false (not confirmed) rather than throwing if inspection itself fails --
 * callers treat "not confirmed" as applied_unverified, not as a hard failure, since
 * the application may genuinely have gone through even if we can't prove it.
 */
async function verifyApplySuccess(page: Page): Promise<boolean> {
  try {
    const bodyText = await page.locator("body").innerText({ timeout: 3000 }).catch(() => "");
    if (SUCCESS_TEXT_PATTERNS.some((p) => p.test(bodyText))) return true;

    const stillShowsApplyButton = await page
      .locator("button:has-text('Quick Apply'), button:has-text('Apply')")
      .first()
      .count()
      .then((n) => n > 0)
      .catch(() => false);
    // If the original apply button is gone (or disabled/renamed), that's a weaker
    // but still useful positive signal that something changed as a result of the click.
    if (!stillShowsApplyButton) return true;

    const appliedBadge = await page
      .locator("text=/already applied/i, button:has-text('Applied'):disabled")
      .first()
      .count()
      .then((n) => n > 0)
      .catch(() => false);
    return appliedBadge;
  } catch {
    return false;
  }
}

async function fillVisibleQuestions(
  page: Page,
  profile: CandidateProfileData,
  resumeText: string,
  answers: Record<string, string>,
): Promise<"ok" | "needs_input"> {
  const fieldGroups = page.locator("div.chatbot_MsgContainer, div.form-group");
  const count = await fieldGroups.count().catch(() => 0);
  let allAnswered = true;

  for (let i = 0; i < count; i++) {
    const group = fieldGroups.nth(i);
    const labelText = (await group.locator("label, .chatbot_Text").first().innerText().catch(() => "")).trim();
    if (!labelText) continue;

    const input = group.locator("input[type='text'], input[type='number'], textarea").first();
    const hasTextInput = await input.count().then((n) => n > 0).catch(() => false);
    if (!hasTextInput) continue;

    const currentValue = await input.inputValue().catch(() => "");
    if (currentValue) continue;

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

function mapKnownField(label: string, profile: CandidateProfileData): string | null {
  const l = label.toLowerCase();
  if (l.includes("phone") || l.includes("mobile")) return profile.phone ?? null;
  if (l.includes("current") && l.includes("ctc")) return profile.currentCtc ?? null;
  if (l.includes("expected") && l.includes("ctc")) return profile.expectedCtc ?? null;
  if (l.includes("notice period")) return profile.noticePeriodDays ?? null;
  if (l.includes("years of experience") || l.includes("total experience")) return profile.totalExperienceYears ?? null;
  if (l.includes("current location") || l.includes("city")) return profile.currentLocation ?? null;
  if (l.includes("full name") || l.includes("your name")) return profile.fullName ?? null;
  if (l.includes("email")) return profile.email ?? null;
  return null;
}
