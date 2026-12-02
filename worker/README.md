# Job AutoPilot — Automation Worker

The long-lived Node process that owns the only Playwright browser contexts in this
system. Separate from the Next.js web app so restarting/redeploying the web app can
never again kill a logged-in LinkedIn/Naukri session (see `ARCHITECTURE.md` at the
repo root for the full "why").

## Running it

```bash
cd worker
npm install
npx prisma generate --schema=prisma/schema.prisma   # only needed once, or after a schema change
npm run dev
```

`npm run dev` runs `tsx watch src/index.ts` — the entry point starts:

1. The `AutomationTask` queue consumer, polling the shared SQLite DB every ~10s
   (`QUEUE_POLL_INTERVAL_MS` in `.env`).
2. A `node-cron` job at 10:00 AM daily (`DAILY_CRON` in `.env`) that inserts the
   day's `search_linkedin`, `scan_linkedin_posts`, and `search_naukri` tasks, and
   jitters any already-pending `apply` tasks across the day.

In production (or anything longer-lived than a dev session) this is meant to run
under pm2 via the `ecosystem.config.js` at the repo root (`ecosystem.config.js` → app
`worker` → `cwd: ./worker`, `npm run dev`, `kill_timeout: 15000`). The generous
`kill_timeout` is deliberate: it gives `context.close()` time to flush the Chromium
profile to disk on a graceful stop/restart. **Do not lower it.** A prior attempt at
this project lost a working LinkedIn login specifically because a restart didn't give
Chromium that chance.

## Environment (`worker/.env`)

| Var | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | `file:../app/dev.db` | Points this worker's own Prisma client at the **same** SQLite file the web app uses. |
| `DAILY_APPLY_MAX` | `8` | Hard per-platform daily apply cap (circuit-breaker/quota safety). |
| `OLLAMA_URL` | `http://localhost:11434` | Local Ollama instance for HR-contact extraction and screening-question answers. |
| `OLLAMA_MODEL` | `qwen2.5:7b` | Model name pulled in Ollama. |
| `DAILY_CRON` | `0 10 * * *` | When the daily task-insertion run fires. |
| `QUEUE_POLL_INTERVAL_MS` | `10000` | How often the queue consumer polls for pending tasks. |

## The one manual step: initial LinkedIn/Naukri login

This worker will **never** type a password or attempt to solve a CAPTCHA/2FA
challenge for LinkedIn or Naukri. That is intentional — automating credential entry
and 2FA is exactly the kind of thing that reads as bot/credential-stuffing behavior,
and this project exists specifically because a prior, less careful attempt got banned
doing things like this.

To connect each platform the first time (or whenever a session gets invalidated and
the circuit breaker flips a platform to `needs_login`):

1. Trigger the login flow for the platform — either via an `AutomationTask` row with
   a type the web app inserts for this, or by calling
   `linkedin.startLoginFlow()` / `naukri.startLoginFlow()` directly (e.g. a one-off
   script, or a future on-demand task type Dev-Core wires up from the UI).
2. A **visible** Chromium window opens to the platform's login page.
3. Log in by hand in that window — including any 2FA prompt. Do not close the
   window immediately after; let the page settle on the logged-in feed/homepage.
4. The session is now stored in `.browser-profiles/<platform>/` (repo root, outside
   git) and persists across worker restarts. The next scheduled run calls
   `verifySession()`, confirms authentication, and flips `PortalSession.status` to
   `connected`.

If LinkedIn/Naukri ever present a CAPTCHA or re-authentication challenge later, the
circuit breaker (`src/circuit-breaker.ts`) detects it automatically, pauses that
platform for 24–48h (jittered), and logs why — no code here attempts to solve it.
You'll need to repeat the manual login step above once the cooldown clears (or
sooner, if you want — just re-trigger the login flow).

## Prisma client strategy

This worker generates its **own** Prisma client (`worker/generated/prisma`, built
from `worker/prisma/schema.prisma`) rather than importing the web app's
`app/generated/prisma` by relative path. Both schemas describe the exact same models
and both clients point at the exact same physical SQLite file
(`app/dev.db`) — this is two generated query-builders over one database, not two
sources of truth. See the header comment in `worker/prisma/schema.prisma` for the
full reasoning (short version: `app/generated/**` is gitignored and may not exist
when this worker is installed/run independently of the web app's own install step —
confirmed true when developing this in an isolated git worktree).

If `app/prisma/schema.prisma` changes, update `worker/prisma/schema.prisma` to match
and re-run `npx prisma generate --schema=prisma/schema.prisma`.

## Module map

| File | Owns |
|---|---|
| `src/browser-session.ts` | Singleton, always-headful, persistent Chromium contexts per platform + human-like interaction primitives + graceful SIGTERM/SIGINT shutdown. |
| `src/circuit-breaker.ts` | `PortalSession.cooldownUntil` checks, challenge/login-wall/WAF-block detection, cooldown tripping. |
| `src/quota.ts` | Daily apply quota (`PortalSession.appliesToday`/`appliesDate`) + jitter helper. |
| `src/ollama.ts` | Local Ollama client for HR-contact extraction and screening-question answers. |
| `src/linkedin.ts` | LinkedIn login/verify/search/post-scan/Easy Apply. |
| `src/naukri.ts` | Naukri login/verify/search/Quick Apply. |
| `src/queue.ts` | `AutomationTask` polling queue consumer + dispatch. |
| `src/index.ts` | Process entry point: shutdown hooks, queue consumer, daily cron. |
| `src/db.ts` | Worker's Prisma client singleton. |
