# Job AutoPilot — Architecture

> Personal project. Upload a resume → AI reviews/tailors it → the system finds matching
> jobs across LinkedIn, Naukri, and safe/free job-board APIs every day at 10 AM → it
> emails HR contacts found in LinkedIn posts with a tailored resume → it applies to
> LinkedIn Easy Apply / Naukri Quick Apply listings automatically. No manual step after
> initial one-time login. No paid tools, no RPA product — pure code.

## Why two processes, not one

Browser automation against LinkedIn/Naukri is inherently fragile (anti-bot detection,
session invalidation) — confirmed first-hand on a prior attempt. Separating "the web app
you look at" from "the thing that owns a live browser session" means restarting/
redeploying the web app during development can never again kill a logged-in session.

```
┌─────────────────────┐        shared SQLite DB (Prisma)        ┌──────────────────────────┐
│   WEB APP (Next.js)  │◄───────────────────────────────────────►│  AUTOMATION WORKER (Node) │
│  dashboard, upload,  │     reads/writes Job, HRContact,         │  long-lived pm2 process,  │
│  review, jobs, emails│     ColdEmail, ApplicationAttempt,       │  owns the only Playwright │
│  connections, settings│    PortalSession, AutomationTask        │  browser contexts         │
└─────────────────────┘                                          └──────────────────────────┘
                                                                           │
                                                                   node-cron: daily 10 AM run
                                                                   + continuously polls
                                                                   AutomationTask queue table
```

No custom internal HTTP API between the two — they just share one SQLite file via
Prisma. The `AutomationTask` table is a simple polling queue (no Redis needed):
the web app (or the worker's own 10 AM cron) inserts a row, the worker polls for
`status: "pending"` rows every ~10s, claims one, processes it, writes the result back.

## Tech stack (100% free)

| Layer | Choice |
|---|---|
| Web app | Next.js 16 (App Router) + Tailwind v4 |
| UI components | shadcn/ui (free, copy-in components) — modern dashboard look, not default-Next.js |
| DB | SQLite + Prisma 7 (better-sqlite3 adapter) — zero-config, shared by both processes |
| AI | Local Ollama (text model) — resume parsing/scoring/tailoring, cold email drafting |
| Safe job discovery | RemoteOK public JSON API + RSS/Google-Jobs scraping — no ToS/ban risk |
| LinkedIn posts + cold email | Playwright (read-only feed scan) + Nodemailer/Gmail App Password |
| LinkedIn/Naukri apply | `rebrowser-playwright` (patched, avoids CDP-leak detection) + `playwright-extra` + `puppeteer-extra-plugin-stealth`, always headful |
| Process management | pm2 (`ecosystem.config.js`, two apps: `web`, `worker`) — survives crashes, no reliance on `next dev` staying open |
| Scheduling | `node-cron` **inside the worker process only** |

## Data model (prisma/schema.prisma) — the shared contract

```prisma
model Resume {
  id             Int      @id @default(autoincrement())
  fileName       String
  filePath       String
  rawText        String
  parsedData     String   // JSON
  aiSuggestions  String   // JSON
  tailoredText   String?
  atsScore       Int?     @default(0)
  status         String   @default("uploaded") // uploaded | analyzed | tailored
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  jobs           Job[]
}

model CandidateProfile {
  id                   Int      @id @default(autoincrement())
  resumeId             Int?
  fullName             String?
  email                String?
  phone                String?
  currentCtc           String?
  expectedCtc          String?
  noticePeriodDays     String?
  totalExperienceYears String?
  currentLocation      String?
  preferredLocations   String?
  workAuthorization    String?
  willingToRelocate    Boolean  @default(true)
  customAnswersJson    String  @default("{}")
  createdAt            DateTime @default(now())
  updatedAt            DateTime @updatedAt
}

model Job {
  id             Int      @id @default(autoincrement())
  resumeId       Int
  resume         Resume   @relation(fields: [resumeId], references: [id])
  title          String
  company        String
  location       String?
  url            String
  description    String
  source         String   // remoteok | google_jobs | linkedin_jobs | linkedin_post | naukri
  applyType      String?  // easy_apply | quick_apply | external
  relevanceScore Float    @default(0)
  status         String   @default("matched") // matched | applied | skipped | failed
  createdAt      DateTime @default(now())
  hrContacts     HRContact[]
  coldEmails     ColdEmail[]
  applications   ApplicationAttempt[]
}

model HRContact {
  id           Int      @id @default(autoincrement())
  jobId        Int
  job          Job      @relation(fields: [jobId], references: [id])
  name         String?
  email        String
  linkedinUrl  String?
  role         String?
  source       String   // linkedin_post | company_page | mx_pattern
  confidence   Int      @default(50)
  createdAt    DateTime @default(now())
}

model ColdEmail {
  id         Int       @id @default(autoincrement())
  jobId      Int
  job        Job       @relation(fields: [jobId], references: [id])
  contactId  Int?
  subject    String
  body       String
  status     String    @default("draft") // draft | sent | failed
  sentAt     DateTime?
  createdAt  DateTime  @default(now())
}

model ApplicationAttempt {
  id           Int       @id @default(autoincrement())
  jobId        Int
  job          Job       @relation(fields: [jobId], references: [id])
  platform     String    // linkedin | naukri
  applyType    String?
  status       String    // ready_to_submit | applied | needs_input | skipped_external | needs_login | failed
  answersJson  String?
  errorReason  String?
  appliedAt    DateTime?
  createdAt    DateTime  @default(now())
}

// One row per platform. Doubles as circuit-breaker state — the worker checks
// cooldownUntil before ever attempting that platform again.
model PortalSession {
  id              Int       @id @default(autoincrement())
  platform        String    @unique // linkedin | naukri
  status          String    @default("disconnected") // connected | needs_login | paused | disconnected
  accountLabel    String?
  profileDir      String
  lastVerifiedAt  DateTime?
  cooldownUntil   DateTime?
  cooldownReason  String?   // e.g. "waf_block" | "challenge" | "rate_limit"
  appliesToday    Int       @default(0)
  appliesDate     String?   // yyyy-mm-dd, reset appliesToday when this rolls over
  updatedAt       DateTime  @updatedAt
}

// The polling queue. Worker claims pending rows, processes, writes back.
model AutomationTask {
  id           Int       @id @default(autoincrement())
  type         String    // search_safe | search_linkedin | search_naukri | scan_linkedin_posts | send_email | apply
  platform     String?   // linkedin | naukri | null for platform-agnostic tasks
  resumeId     Int?
  jobId        Int?
  payloadJson  String    @default("{}")
  status       String    @default("pending") // pending | running | done | failed | skipped
  attempts     Int       @default(0)
  resultJson   String?
  scheduledFor DateTime  @default(now())
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt
}

model AutomationRun {
  id        Int      @id @default(autoincrement())
  taskId    Int?
  step      String
  status    String   // running | done | failed
  details   String?
  createdAt DateTime @default(now())
}
```

## Module breakdown (risk-tiered, build in this order)

| # | Module | Risk | Owns |
|---|---|---|---|
| 1 | Resume upload + AI review/tailor | None | Web app |
| 2 | RemoteOK/RSS safe job discovery + AI matching | None | Web app (worker-triggered via task) |
| 3 | LinkedIn post scanning + HR email extraction + cold email send | Low | Worker (read-only scan) + Web app (send) |
| 4 | 10 AM daily scheduler | None | Worker (`node-cron`) |
| 5 | LinkedIn/Naukri Easy Apply / Quick Apply | High, best-effort | Worker |

## Safety design for module 5 (non-negotiable, enforced in code not by a human)

- **Headful always.** Never headless for anything that touches a real form.
- **Stealth stack**: `rebrowser-playwright` + `playwright-extra` + stealth plugin.
- **Human-like interaction primitives**: mouse moves through intermediate points,
  `page.keyboard.type()` with randomized per-key delay instead of `.fill()`, scroll
  before click, random 1–4s pauses between actions.
- **Circuit breaker**: before any action, check `PortalSession.cooldownUntil`. Any
  WAF/CAPTCHA/challenge response found during a run → set `cooldownUntil` 24–48h out,
  log `cooldownReason`, stop immediately, do not retry. No human needed to decide this;
  it's just a conservative automatic timer.
- **Daily quota + jitter**: hard cap per platform per day (`appliesToday` vs a configured
  max), spread across the day with randomized jitter — never a burst.
- **Known hard limit, stated plainly**: if LinkedIn/Naukri ever present a CAPTCHA or
  2FA challenge, no code here can solve it. The circuit breaker pauses that platform
  automatically; a human has to manually re-authenticate eventually, but the system
  degrades gracefully (other modules keep working) rather than erroring loudly.

## UI direction (module 1 dev)

shadcn/ui components on a dashboard shell: persistent sidebar (Dashboard, Resume, Jobs,
Applications, Emails, Connections, Automation), top bar with live health pills (Ollama /
SMTP / LinkedIn / Naukri, the last two reflecting `PortalSession.status` including a
visible "paused — cooldown until X" state). Loading skeletons + empty + error states on
every page — not blank screens. This is the one part of the previous attempt that
worked well; keep raising the bar, don't regress it.

## File ownership (three parallel devs, strict — avoids merge conflicts)

- **Dev-UI**: `app/app/**/page.tsx`, `app/app/layout.tsx`, `app/app/globals.css`,
  `app/components/**`. Calls API routes as a client; codes defensively since Dev-Core's
  routes may be mid-build in parallel.
- **Dev-Core**: `app/app/api/**`, `app/lib/**` (ai, parsers, mailer, safe job discovery),
  `prisma/**`, `tests/**`. Owns modules 1 and 2, plus the cold-email *send* endpoint for
  module 3 (the *scan* half of module 3 is the worker's job).
  Also owns writing `AutomationTask` rows for any user-triggered on-demand action.
- **Dev-Worker**: a new top-level `worker/` directory (sibling to `app/`, own
  `package.json`/`tsconfig.json`, imports the Prisma client generated under `app/`).
  Owns the stealth browser stack, LinkedIn/Naukri session + login flow, LinkedIn post
  scanning, the circuit breaker, the 10 AM cron, and the `AutomationTask` queue consumer.
  Does not touch anything under `app/app/**` or `app/components/**`.

## Process management

`ecosystem.config.js` at the repo root, two pm2 apps:
- `web`: `npm run dev` (or `next start` for a built version) inside `app/`
- `worker`: the compiled worker entry inside `worker/`, restart policy `on-failure` with
  backoff, **never** `--kill-timeout` tuned so aggressively that a graceful
  `context.close()` gets cut off (this exact mistake cost a login session last time).
