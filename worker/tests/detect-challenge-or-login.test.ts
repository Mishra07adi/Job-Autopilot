// tests/detect-challenge-or-login.test.ts
//
// Regression test for a bug found live: Naukri's startLoginFlow navigates to
// https://www.naukri.com/nlogin/login ON PURPOSE, then called detectChallengeOrLogin
// to check the login page itself wasn't a WAF block in disguise. But the login-wall
// rule matches on the URL containing "naukri.com/nlogin" -- which is trivially true
// for the login page you just navigated to -- so it tripped "needs_login" on every
// single call regardless of whether anything was actually wrong. skipLoginWallCheck
// exists specifically to fix this; this test pins the behavior so it can't regress.
//
// Uses a minimal fake Page (just the methods detectChallengeOrLogin actually calls)
// rather than a real browser -- no network/Chromium needed for this test.
import test from "node:test";
import assert from "node:assert/strict";
import { detectChallengeOrLogin } from "../src/circuit-breaker.js";
import type { Page } from "rebrowser-playwright";

function fakePage(opts: { url: string; title?: string; bodyText?: string }): Page {
  return {
    url: () => opts.url,
    title: async () => opts.title ?? "",
    locator: () => ({
      innerText: async () => opts.bodyText ?? "",
    }),
  } as unknown as Page;
}

test("detectChallengeOrLogin: Naukri's own login URL trips needs_login by default", async () => {
  const page = fakePage({ url: "https://www.naukri.com/nlogin/login", title: "Naukri Login" });
  const result = await detectChallengeOrLogin(page, "naukri");
  assert.equal(result.hit, true);
  assert.equal(result.reason, "needs_login");
});

test("detectChallengeOrLogin: skipLoginWallCheck lets the same login URL pass through clean", async () => {
  const page = fakePage({ url: "https://www.naukri.com/nlogin/login", title: "Naukri Login" });
  const result = await detectChallengeOrLogin(page, "naukri", { skipLoginWallCheck: true });
  assert.equal(result.hit, false);
});

test("detectChallengeOrLogin: skipLoginWallCheck still catches a genuine WAF block on the login page", async () => {
  const page = fakePage({
    url: "https://www.naukri.com/nlogin/login",
    title: "Access Denied",
    bodyText: "You don't have permission to access this server. Reference #18.7d392017.1796199738.48c605",
  });
  const result = await detectChallengeOrLogin(page, "naukri", { skipLoginWallCheck: true });
  assert.equal(result.hit, true);
  assert.equal(result.reason, "waf_block");
});

test("detectChallengeOrLogin: LinkedIn's feed URL (not a login page) still trips needs_login when redirected to login", async () => {
  // This is the OTHER, legitimate use of the login-wall check (verifySession
  // navigating to an authenticated page and landing on a login wall instead) --
  // skipLoginWallCheck must stay false here, and this must still fire.
  const page = fakePage({ url: "https://www.linkedin.com/login?session_redirect=%2Ffeed" });
  const result = await detectChallengeOrLogin(page, "linkedin");
  assert.equal(result.hit, true);
  assert.equal(result.reason, "needs_login");
});
