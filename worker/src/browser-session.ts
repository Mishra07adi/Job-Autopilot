// browser-session.ts
//
// The ONLY place in this entire system that opens a browser pointed at LinkedIn or
// Naukri. A prior attempt at this project failed badly: sessions got silently logged
// out, Naukri's Akamai Bot Manager WAF outright blocked the profile, and a careless
// SIGKILL (no graceful Chromium shutdown) destroyed a working login. Every decision
// in this file exists to not repeat one of those three failures:
//
//   1. Headful ALWAYS for LinkedIn/Naukri — never headless. Headless Chromium has a
//      fundamentally different fingerprint and is far more likely to trip anti-bot
//      detection on sites that actively fingerprint for it.
//   2. Persistent context per platform, stored on disk under .browser-profiles/<platform>
//      (repo root, sibling to app/ and worker/) so cookies/localStorage/session survive
//      process restarts — we are not trying to re-login from scratch every run.
//   3. Singleton per platform at the module level: once a context is open for a
//      platform, every caller in this process reuses the SAME context. We never
//      casually close and reopen one; closing a persistent context flushes its
//      profile dir to disk, and repeatedly doing that is itself a source of the
//      corruption that destroyed the previous login.
//   4. A graceful shutdown() hooked to SIGTERM and SIGINT. This is the exact gap
//      that destroyed a working login last time (a bare SIGKILL / process restart
//      with no chance for Chromium to flush its profile state). pm2's restart/stop
//      behavior and manual `kill` both send SIGTERM before any SIGKILL, so as long
//      as we await context.close() in that handler, Chromium gets to write its
//      profile state cleanly before the process exits. (We cannot catch SIGKILL —
//      nothing can — but we CAN make sure we never need to: never tune a kill-timeout
//      so aggressively that SIGTERM is immediately followed by SIGKILL. That is a
//      process-management concern, documented again in ecosystem.config.js.)
//
// Human-like interaction primitives (humanDelay/humanType/humanClick) exist because
// `.fill()` and instant `.click()` are two of the most trivially fingerprintable
// automation signatures. We never use them against LinkedIn/Naukri.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { addExtra } from "playwright-extra";
import StealthPlugin from "puppeteer-extra-plugin-stealth";
import { chromium as rebrowserChromium } from "rebrowser-playwright";
import type { BrowserContext, Locator, Page } from "rebrowser-playwright";

export type Platform = "linkedin" | "naukri";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// worker/src/browser-session.ts -> repo root is two levels up from worker/
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const PROFILES_ROOT = path.join(REPO_ROOT, ".browser-profiles");

// playwright-extra's own .d.ts declares its API against a bare `playwright-core`
// peer-dependency type import. In this monorepo-ish layout that bare specifier can
// resolve (for type-checking purposes only, never at runtime) to a *different*
// physically-installed playwright-core belonging to the sibling app/ project, which
// TypeScript then treats as a structurally-identical-but-nominally-different type
// from rebrowser-playwright-core's BrowserContext/Page/Locator. Both are, at runtime,
// the exact same Playwright object shape (rebrowser-playwright is a thin patch over
// playwright-core), so we intentionally widen to `unknown` at this one boundary call
// and re-narrow to OUR canonical rebrowser-playwright types immediately after. This
// keeps every other line in this file (and every file that imports from here) typed
// strictly against rebrowser-playwright, with no `any` leaking further than this spot.
const stealthChromium = addExtra(rebrowserChromium) as unknown as typeof rebrowserChromium & {
  use: (plugin: unknown) => void;
};
stealthChromium.use(StealthPlugin());

/** Module-level singleton map: one persistent context per platform, ever. */
const contexts = new Map<Platform, BrowserContext>();
/** Guards against two concurrent callers racing to launch the same platform twice. */
const launchLocks = new Map<Platform, Promise<BrowserContext>>();

function profileDirFor(platform: Platform): string {
  return path.join(PROFILES_ROOT, platform);
}

export function getProfileDir(platform: Platform): string {
  return profileDirFor(platform);
}

/**
 * Returns the persistent browser context for a platform, launching it if this is
 * the first call in this process. Always headful by default and — for linkedin/naukri
 * specifically — headful is non-negotiable regardless of the flag passed in; the
 * `headful` parameter exists only so non-sensitive future platforms could opt into
 * headless, which does not apply to anything built so far.
 */
export async function getPersistentContext(
  platform: Platform,
  headful = true,
): Promise<BrowserContext> {
  const existing = contexts.get(platform);
  if (existing) return existing;

  const pending = launchLocks.get(platform);
  if (pending) return pending;

  const launchPromise = (async () => {
    const forceHeadful = platform === "linkedin" || platform === "naukri" ? true : headful;
    const userDataDir = profileDirFor(platform);

    const context = await stealthChromium.launchPersistentContext(userDataDir, {
      headless: !forceHeadful,
      viewport: { width: 1366, height: 850 },
      args: [
        "--disable-blink-features=AutomationControlled",
        "--start-maximized",
      ],
    });

    // If Chromium crashes or the user closes the visible window by hand, drop our
    // reference so a future call re-launches cleanly instead of using a dead handle.
    context.on("close", () => {
      contexts.delete(platform);
      launchLocks.delete(platform);
    });

    contexts.set(platform, context);
    return context;
  })();

  launchLocks.set(platform, launchPromise);
  try {
    return await launchPromise;
  } finally {
    launchLocks.delete(platform);
  }
}

export function getOpenPlatforms(): Platform[] {
  return Array.from(contexts.keys());
}

/** Random pause, inclusive of both bounds, in milliseconds. */
export function humanDelay(minMs = 400, maxMs = 1400): Promise<void> {
  const ms = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Types text character-by-character with randomized per-key delay, mimicking a human
 * typing cadence. Deliberately never uses locator.fill() — a single DOM value-set
 * call is one of the most trivially fingerprintable automation signatures.
 */
export async function humanType(
  locator: Locator,
  text: string,
  opts: { minDelayMs?: number; maxDelayMs?: number } = {},
): Promise<void> {
  const { minDelayMs = 60, maxDelayMs = 180 } = opts;
  await locator.click();
  await humanDelay(150, 400);
  for (const char of text) {
    await locator.press(char === " " ? "Space" : char, { delay: 0 }).catch(async () => {
      // Fallback for characters `.press()` can't name (most printable chars are fine,
      // but be defensive for punctuation/unicode edge cases).
      await locator.page().keyboard.insertText(char);
    });
    const delay = Math.floor(Math.random() * (maxDelayMs - minDelayMs + 1)) + minDelayMs;
    await new Promise((resolve) => setTimeout(resolve, delay));
    // Occasionally pause a bit longer, like a human thinking mid-word.
    if (Math.random() < 0.05) await humanDelay(200, 600);
  }
}

/**
 * Moves the mouse through a handful of intermediate points before clicking, instead
 * of an instant locator.click() teleport. Scrolls the element into view first.
 */
export async function humanClick(locator: Locator, page?: Page): Promise<void> {
  const resolvedPage = page ?? locator.page();
  await locator.scrollIntoViewIfNeeded();
  await humanDelay(150, 500);

  const box = await locator.boundingBox();
  if (!box) {
    // Element not visible/measurable (rare) — fall back to a plain click rather than
    // throwing, since scrollIntoViewIfNeeded already ran.
    await locator.click();
    return;
  }

  const targetX = box.x + box.width / 2 + (Math.random() - 0.5) * Math.min(10, box.width / 4);
  const targetY = box.y + box.height / 2 + (Math.random() - 0.5) * Math.min(10, box.height / 4);

  // Move through 3-5 intermediate points from a plausible starting corner.
  const steps = 3 + Math.floor(Math.random() * 3);
  const startX = Math.max(0, targetX - 200 - Math.random() * 200);
  const startY = Math.max(0, targetY - 150 - Math.random() * 150);

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const jitterX = (Math.random() - 0.5) * 8;
    const jitterY = (Math.random() - 0.5) * 8;
    await resolvedPage.mouse.move(
      startX + (targetX - startX) * t + jitterX,
      startY + (targetY - startY) * t + jitterY,
    );
    await humanDelay(20, 80);
  }

  await resolvedPage.mouse.move(targetX, targetY);
  await humanDelay(80, 250);
  await resolvedPage.mouse.down();
  await humanDelay(40, 120);
  await resolvedPage.mouse.up();
}

let shutdownHooked = false;
let shuttingDown = false;

/**
 * Closes every open persistent context gracefully, awaiting context.close() for each
 * so Chromium flushes profile state to disk before the process exits. Safe to call
 * multiple times (idempotent while in flight).
 */
export async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  const entries = Array.from(contexts.entries());
  for (const [platform, context] of entries) {
    try {
      // eslint-disable-next-line no-console
      console.log(`[browser-session] closing ${platform} context gracefully...`);
      await context.close();
      // eslint-disable-next-line no-console
      console.log(`[browser-session] ${platform} context closed cleanly.`);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`[browser-session] error closing ${platform} context:`, err);
    } finally {
      contexts.delete(platform);
    }
  }

  shuttingDown = false;
}

/**
 * Wires shutdown() to SIGTERM and SIGINT exactly once. Call this from the process
 * entry point (index.ts) as early as possible. This is the fix for the exact gap
 * that destroyed a working LinkedIn login previously: a SIGKILL-style restart gave
 * Chromium zero chance to flush state. SIGTERM/SIGINT (what pm2 and Ctrl-C send
 * before ever escalating to SIGKILL) now trigger a graceful context.close() first.
 */
export function installShutdownHooks(): void {
  if (shutdownHooked) return;
  shutdownHooked = true;

  const handle = (signal: string) => {
    // eslint-disable-next-line no-console
    console.log(`[browser-session] received ${signal}, flushing browser state before exit...`);
    shutdown()
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.error("[browser-session] shutdown() threw during signal handling:", err);
      })
      .finally(() => {
        process.exit(0);
      });
  };

  process.on("SIGTERM", () => handle("SIGTERM"));
  process.on("SIGINT", () => handle("SIGINT"));
}
