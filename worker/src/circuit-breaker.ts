// circuit-breaker.ts
//
// Non-negotiable safety gate (see ARCHITECTURE.md "Safety design for module 5").
// Every single action this worker takes against LinkedIn or Naukri must pass through
// here first. The previous attempt at this project ran straight into things this
// module exists to catch automatically, with no human in the loop needed to decide
// anything in the moment:
//   - sessions silently logged out (-> "needs_login")
//   - Naukri's Akamai Bot Manager WAF outright blocking the profile with an
//     "Access Denied" page (-> "waf_block")
//   - generic CAPTCHA / "verify you're human" challenge walls (-> "challenge")
//
// On any of the above: set PortalSession.cooldownUntil 24-48h out (jittered so two
// platforms never resume at the exact same instant), set cooldownReason, flip status,
// and return immediately. We NEVER retry in the same run — that's what caused repeat
// bans/lockouts previously. A human has to notice and re-authenticate eventually (for
// needs_login) but the rest of the system (safe job search, LinkedIn post scanning on
// the OTHER platform, etc.) keeps working regardless.
import type { Page } from "rebrowser-playwright";
import { prisma } from "./db.js";
import type { Platform } from "./browser-session.js";

export type CooldownReason = "needs_login" | "challenge" | "waf_block" | "rate_limit";

export interface CircuitBreakerCheck {
  allowed: boolean;
  reason?: string;
}

/**
 * Checks PortalSession.cooldownUntil for a platform. If it's still in the future,
 * the circuit is open (tripped) and the caller must not attempt anything. Also
 * ensures a PortalSession row exists (creates a disconnected one if missing) so
 * every other module can assume the row is there.
 */
export async function checkCircuitBreaker(platform: Platform): Promise<CircuitBreakerCheck> {
  const session = await ensurePortalSession(platform);

  if (session.cooldownUntil && session.cooldownUntil.getTime() > Date.now()) {
    const until = session.cooldownUntil.toISOString();
    console.log(
      `[circuit-breaker] ${platform} is in cooldown until ${until} (reason: ${session.cooldownReason ?? "unknown"}). Skipping.`,
    );
    return {
      allowed: false,
      reason: `cooldown active until ${until} (${session.cooldownReason ?? "unknown"})`,
    };
  }

  return { allowed: true };
}

export async function ensurePortalSession(platform: Platform) {
  // upsert, not findUnique-then-create: the latter has a race window between the
  // read and the write where two concurrent callers can both see "no row" and both
  // attempt to create one, and the loser throws a unique-constraint error instead
  // of just getting the row. Found by the concurrent-quota test in
  // tests/circuit-breaker-and-quota.test.ts -- upsert's insert-or-update is a
  // single atomic statement, so concurrent callers converge on one row instead of
  // racing to create it.
  return prisma.portalSession.upsert({
    where: { platform },
    create: {
      platform,
      status: "disconnected",
      profileDir: `.browser-profiles/${platform}`,
    },
    update: {},
  });
}

/**
 * 24-48h out from now for a genuine hostile signal (WAF block / CAPTCHA / rate
 * limit) -- jittered so platforms don't resume in lockstep. "needs_login" gets a
 * much shorter cooldown: it isn't a hostile block, it's just "not authenticated",
 * and the fix is immediate (a human logs in) rather than something to wait a day
 * for. This cooldown only exists to stop the worker's OWN automated search/apply/
 * scan tasks from busy-looping against a login wall every poll cycle -- it must
 * never be the thing standing between a human and fixing needs_login, which is
 * why handleOpenLogin in queue.ts bypasses the breaker check entirely regardless
 * of this value.
 */
function jitteredCooldownUntil(reason: CooldownReason): Date {
  if (reason === "needs_login") {
    const minMs = 5 * 60 * 1000;
    const maxMs = 15 * 60 * 1000;
    return new Date(Date.now() + minMs + Math.random() * (maxMs - minMs));
  }
  const minMs = 24 * 60 * 60 * 1000;
  const maxMs = 48 * 60 * 60 * 1000;
  const ms = minMs + Math.random() * (maxMs - minMs);
  return new Date(Date.now() + ms);
}

/**
 * Trips the circuit breaker for a platform: sets a jittered cooldown (24-48h for a
 * real block, 5-15min for needs_login -- see jitteredCooldownUntil), records the
 * reason, and updates PortalSession.status. Call this the moment
 * detectChallengeOrLogin (or any other check) finds a problem, then return
 * immediately from the caller -- do not attempt anything else in that run.
 */
export async function tripCircuitBreaker(platform: Platform, reason: CooldownReason): Promise<void> {
  const cooldownUntil = jitteredCooldownUntil(reason);
  const status = reason === "needs_login" ? "needs_login" : "paused";

  await prisma.portalSession.upsert({
    where: { platform },
    create: {
      platform,
      status,
      profileDir: `.browser-profiles/${platform}`,
      cooldownUntil,
      cooldownReason: reason,
    },
    update: {
      status,
      cooldownUntil,
      cooldownReason: reason,
    },
  });

  console.error(
    `[circuit-breaker] TRIPPED for ${platform}: reason=${reason}, cooldownUntil=${cooldownUntil.toISOString()}. Not retrying this run.`,
  );
}

/** Marks a platform as healthy after a successful, challenge-free action. */
export async function recordHealthyCheck(platform: Platform): Promise<void> {
  await prisma.portalSession.upsert({
    where: { platform },
    create: {
      platform,
      status: "connected",
      profileDir: `.browser-profiles/${platform}`,
      lastVerifiedAt: new Date(),
    },
    update: {
      status: "connected",
      lastVerifiedAt: new Date(),
      cooldownUntil: null,
      cooldownReason: null,
    },
  });
}

interface ChallengeSignal {
  hit: boolean;
  reason?: CooldownReason;
  detail?: string;
}

const LOGIN_WALL_HOSTS = ["linkedin.com/login", "linkedin.com/checkpoint", "naukri.com/nlogin"];

const CHALLENGE_TEXT_PATTERNS = [
  /verify you(?:'| a)re a human/i,
  /unusual activity/i,
  /security check/i,
  /complete.{0,20}captcha/i,
  /prove you.?re not a robot/i,
  /we want to make sure it.?s really you/i,
  /let.?s do a quick security check/i,
];

// Akamai Bot Manager block pages — seen first-hand on Naukri in the prior attempt.
const WAF_BLOCK_PATTERNS = [
  /access denied/i,
  /edgesuite\.net/i,
  /reference #\d+\.[0-9a-f]+\.\d+/i, // Akamai's canonical "Reference #18.xxxx" error id format
  /you don.?t have permission to access/i,
];

/**
 * Inspects the current page's URL/title/visible text for a login wall, a CAPTCHA /
 * "verify you are human" challenge, or an Akamai-style WAF block page (the exact
 * "Access Denied" / edgesuite.net block seen on Naukri previously). Does NOT trip
 * the breaker itself -- callers should call tripCircuitBreaker() with the returned
 * reason so the call site can log/contextualize before stopping.
 *
 * `skipLoginWallCheck`: pass true when the caller just navigated TO a login page on
 * purpose (e.g. startLoginFlow opening naukri.com/nlogin/login) -- the login-wall
 * check below matches on the login URL itself, so without this it would trip
 * "needs_login" on every single call regardless of whether anything is actually
 * wrong, since arriving at the login page you just navigated to isn't a redirect,
 * it's expected. Found live: Naukri's startLoginFlow tripped needs_login on every
 * attempt for exactly this reason, making it impossible to tell a real block from
 * a normal login page load. Callers verifying an ALREADY-AUTHENTICATED page (e.g.
 * verifySession navigating to the feed/home URL) should leave this false --
 * ending up back on a login page there really does mean "redirected", not expected.
 */
export async function detectChallengeOrLogin(
  page: Page,
  platform: Platform,
  options: { skipLoginWallCheck?: boolean } = {},
): Promise<ChallengeSignal> {
  const url = page.url();

  // 1. Login wall -- session got silently logged out, or we're not authenticated yet.
  if (!options.skipLoginWallCheck && LOGIN_WALL_HOSTS.some((fragment) => url.includes(fragment))) {
    return { hit: true, reason: "needs_login", detail: `redirected to login wall: ${url}` };
  }

  // Inspecting the page (title/body text) can itself fail -- a timeout, a detached
  // frame, a page that never finishes rendering. Code reviewer flagged (correctly)
  // that the previous version caught these into "" and let them fall straight
  // through every pattern test as if the page had loaded cleanly with no challenge
  // text -- i.e. this safety gate was failing OPEN on exactly the cases ("can't
  // tell what this page is") it exists to be conservative about. Track inspection
  // failures explicitly and treat them as a hit (fail closed) rather than silently
  // reading as "no challenge found".
  let inspectionFailed = false;
  const title = await page.title().catch(() => {
    inspectionFailed = true;
    return "";
  });

  // Grab visible body text once; reuse for both challenge and WAF checks.
  const bodyText = await page
    .locator("body")
    .innerText({ timeout: 5000 })
    .catch(() => {
      inspectionFailed = true;
      return "";
    });

  const haystack = `${title}\n${bodyText}`.slice(0, 5000); // bound the scan, pages can be huge

  // 2. Akamai-style WAF block page (Naukri's known failure mode).
  for (const pattern of WAF_BLOCK_PATTERNS) {
    if (pattern.test(haystack) || pattern.test(url)) {
      return {
        hit: true,
        reason: "waf_block",
        detail: `WAF block pattern matched (${pattern}) on ${platform} at ${url}`,
      };
    }
  }

  // 3. Generic CAPTCHA / human-verification challenge.
  for (const pattern of CHALLENGE_TEXT_PATTERNS) {
    if (pattern.test(haystack)) {
      return {
        hit: true,
        reason: "challenge",
        detail: `challenge pattern matched (${pattern}) on ${platform} at ${url}`,
      };
    }
  }

  // Fail closed: we couldn't actually read the page (title/body inspection threw or
  // timed out) and none of the known patterns matched because there was nothing
  // reliable to match against -- this is "can't tell what this page is", not
  // "confirmed clean". Treat it as a challenge hit rather than letting the caller
  // proceed on an unverified page.
  if (inspectionFailed) {
    return {
      hit: true,
      reason: "challenge",
      detail: `page inspection failed (title/body unreadable) on ${platform} at ${url} -- treating as a potential challenge rather than assuming the page is clear`,
    };
  }

  return { hit: false };
}

/**
 * Convenience wrapper: runs detectChallengeOrLogin, and if it hits, trips the
 * breaker and returns true (meaning "stop now"). Returns false if clear to proceed.
 * See detectChallengeOrLogin's doc comment for when to pass skipLoginWallCheck.
 */
export async function guardOrTrip(
  page: Page,
  platform: Platform,
  options: { skipLoginWallCheck?: boolean } = {},
): Promise<boolean> {
  const signal = await detectChallengeOrLogin(page, platform, options);
  if (signal.hit && signal.reason) {
    console.error(`[circuit-breaker] ${signal.detail}`);
    await tripCircuitBreaker(platform, signal.reason);
    return true;
  }
  return false;
}
