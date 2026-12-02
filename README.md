# Job AutoPilot

A personal, fully-automated job search assistant. Upload a resume once — every day at
**10 AM** it reviews/tailors that resume with a local AI, searches LinkedIn, Naukri, and
free job-board APIs for matching roles, scans LinkedIn posts for HR contacts and sends
them a personalized cold email with your resume attached, and applies to LinkedIn Easy
Apply / Naukri Quick Apply listings — all with **no manual step** after the one-time
login, and using **100% free tools** (local AI, free APIs, no paid services).

> For the full technical design (data model, module-by-module risk tiers, exact safety
> mechanics), see [`ARCHITECTURE.md`](./ARCHITECTURE.md). This file is the "what is this
> and how do I run it" overview.

## What it actually does

| Stage | What happens | Risk |
|---|---|---|
| **Resume review** | Upload a PDF/DOCX/text resume → a local AI scores it (ATS-style), suggests improvements by priority, and can rewrite accepted sections → download the tailored version as a real `.docx`/`.txt` | None |
| **Job discovery (safe tier)** | RemoteOK's public API + Google Jobs, scored for relevance against your resume by the local AI | None — no login, no scraping risk |
| **LinkedIn post scanning** | Reads your LinkedIn feed/search for "we're hiring, email me" posts, extracts the HR contact | Low (read-only) |
| **Cold email** | AI drafts a personalized email per contact (always "Dear Sir/Madam," never names the hiring company in the body — see below), attaches your tailored resume, sends via your Gmail | Low |
| **LinkedIn/Naukri apply** | A real, visible, bot-fingerprint-hardened browser session navigates to a job, fills the Easy Apply / Quick Apply form using your profile data, answers unknown screening questions via AI, and submits — for real, no confirm click | High, best-effort |
| **Daily schedule** | A background worker fires all of the above automatically at 10 AM | — |

## Why it's built the way it is

LinkedIn and Naukri actively fight automation. A prior attempt at this exact project
ran straight into that: a session got silently logged out, Naukri's bot-detection
(Akamai) outright blocked the profile with an "Access Denied" page, and a careless
process restart destroyed a working login. This version is a deliberate redo with that
experience baked in:

- **Two separate processes**, not one app. The web dashboard (Next.js) never touches a
  browser. A separate, long-lived **worker** process is the only thing that ever opens
  Chromium against LinkedIn/Naukri — so restarting/redeploying the dashboard during
  development can never again kill a live login session.
- **A circuit breaker, not a human, decides when to stop.** Every single worker action
  against LinkedIn/Naukri checks a cooldown first. Any WAF block, CAPTCHA, or
  unreadable/timed-out page is treated as "assume the worst" and trips a 24–48h
  automatic cooldown for that platform — the rest of the system (the other platform,
  safe job search, etc.) keeps working regardless.
- **A hard daily quota**, enforced atomically (not a race-prone read-then-write), caps
  how many applications go out per platform per day, spread across the day rather than
  bursting all at once right at 10 AM.
- **No human-confirm gate on real sends/applies** — that's an explicit design choice for
  this version (a prior version required a manual click before any real email/apply;
  this one doesn't). The circuit breaker and quota above are the only safety nets, by
  design, so they were built, tested, and code-reviewed accordingly.
- **The one thing that is NOT automated, on purpose**: the initial LinkedIn/Naukri
  login. Typing a password and solving 2FA/CAPTCHA programmatically is exactly what
  reads as credential-stuffing / bot behavior to these platforms — a human logs in once
  by hand in a visible browser window the worker opens, and the session persists from
  then on.

## Tech stack (100% free)

- **Web app**: Next.js 16 (App Router) + Tailwind v4 + shadcn/ui
- **Database**: SQLite via Prisma 7 (shared by both processes, zero external DB to run)
- **AI**: Local [Ollama](https://ollama.com) — nothing sent to a paid API
- **Safe job discovery**: RemoteOK's public JSON API, Google Jobs
- **Automation worker**: `rebrowser-playwright` + `playwright-extra` + a stealth plugin
  (patches the common headless/automation fingerprints), always running headful
- **Email**: Nodemailer via a Gmail App Password
- **Scheduling**: `node-cron` inside the worker process

## Project structure

```
Job AutoPilot/
├── ARCHITECTURE.md       # full technical design doc
├── ecosystem.config.js   # pm2 config to run both processes together
├── app/                  # Next.js dashboard + API routes + Prisma schema
│   ├── app/              # pages (App Router) and app/api/** (API routes)
│   ├── components/       # UI components (shadcn/ui-based)
│   ├── lib/               # resume parsing/AI, job search, cold email, mailer
│   └── prisma/            # schema.prisma + migrations (source of truth for the DB)
└── worker/                # the automation worker — the only process that opens a browser
    ├── src/
    │   ├── circuit-breaker.ts   # the safety gate (see ARCHITECTURE.md)
    │   ├── quota.ts             # daily apply cap
    │   ├── linkedin.ts / naukri.ts   # per-platform login/search/apply
    │   ├── queue.ts             # polls AutomationTask rows and dispatches them
    │   └── index.ts             # entry point: 10 AM cron + the queue consumer
    └── tests/                  # circuit-breaker/quota regression tests
```

## Getting started

### Prerequisites

- Node.js 20+
- [Ollama](https://ollama.com) installed and running locally, with a text model pulled:
  ```bash
  ollama pull qwen2.5:7b
  ```
  (Avoid vision-language models here — pick a plain text model.)
- A Gmail account with an [App Password](https://myaccount.google.com/apppasswords)
  (only needed if you want cold emails to actually send)

### 1. Install dependencies

```bash
cd app && npm install && npx playwright install chromium
cd ../worker && npm install
```

### 2. Configure environment variables

```bash
cp app/.env.example app/.env.local   # fill in SMTP credentials, etc.
cp worker/.env.example worker/.env 2>/dev/null || true  # worker has sensible defaults; see worker/README.md
```

See `app/.env.example` for every variable the web app uses, and
[`worker/README.md`](./worker/README.md) for the worker's.

### 3. Set up the database

```bash
cd app
npx prisma migrate dev
```

The worker reads the same SQLite file (`app/dev.db`) via its own generated Prisma
client — see `worker/prisma/schema.prisma`'s header comment for why it's a separate
generated client rather than an import of the app's.

### 4. Run both processes

Easiest: use pm2 from the repo root.

```bash
npm install -g pm2   # one-time
pm2 start ecosystem.config.js
pm2 logs             # watch both processes
```

Or run them separately in two terminals for development:

```bash
cd app && npm run dev        # dashboard at http://localhost:3000
cd worker && npm run dev     # automation worker (tsx watch)
```

### 5. The one manual step: connect LinkedIn/Naukri

Open the dashboard's **Connections** page and click **Login** for each platform. A
real, visible browser window opens — log in by hand (including any 2FA/CAPTCHA
prompt), then click **Verify**. From then on the session persists in
`.browser-profiles/<platform>/` and the worker uses it automatically; you shouldn't
need to repeat this unless the circuit breaker reports the platform as paused/logged
out.

### 6. Upload a resume and let it run

Upload your resume on the **Resume** page, fill in your screening-question answers
under **Connections** (current/expected CTC, notice period, etc. — used to auto-answer
application forms), and the 10 AM daily run takes it from there. You can also trigger
any stage manually from the **Automation** page's "Run now" control.

## Running the tests

```bash
cd app && npm test        # resume tailoring, cold-email rules, job dedup
cd worker && npm test      # circuit-breaker + daily-quota safety logic
```

`worker/npm test` runs `prisma db push` against a disposable temp SQLite file it
creates and deletes itself (never the real `dev.db`) — Prisma's own safety tooling may
ask you to confirm this the first time an AI agent runs it in your environment; that's
expected and safe to approve for this specific throwaway-file use.

## Known limitations

- **LinkedIn/Naukri apply is best-effort, not guaranteed.** These platforms evolve
  their anti-bot defenses; the circuit breaker is designed to fail safe (pause rather
  than push through) when it can't tell what's happening, which means it will
  sometimes pause a platform conservatively rather than risk your account.
- **CAPTCHA/2FA can't be solved by this system** — by design, not as a bug. If one
  appears, the breaker pauses that platform and a human has to re-authenticate
  eventually.
- **Naukri specifically has previously returned an outright WAF block** during
  development of this project. Expect it to be the less reliable of the two platforms.
- This is a **personal, single-user project** with no authentication layer of its own —
  don't expose it beyond localhost without adding that first.

## A note on responsible use

This automates real actions against real platforms and sends real emails on your
behalf. Review LinkedIn's and Naukri's terms of service for your own use case, keep the
daily quotas conservative, and treat the circuit breaker's pauses as a signal to slow
down, not an obstacle to route around.
