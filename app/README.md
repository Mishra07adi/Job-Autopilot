# Job AutoPilot — web app

This is the Next.js dashboard + API half of **Job AutoPilot**. For what the project
does, how to set it up, and how it fits together with the `worker/` process, see the
[repo root README](../README.md) and [ARCHITECTURE.md](../ARCHITECTURE.md).

Quick reference for this package specifically:

```bash
npm install
npx playwright install chromium
cp .env.example .env.local   # fill in SMTP credentials etc.
npx prisma migrate dev
npm run dev                   # http://localhost:3000
```

- `npm test` — resume tailoring, cold-email rules, job dedup (`node:test` via `tsx`)
- `npm run lint` / `npm run build` — standard Next.js checks
