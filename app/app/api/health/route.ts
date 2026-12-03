// GET /api/health
// Checks reachability of Ollama and SMTP, plus reports PortalSession status
// rows (linkedin/naukri) as-is from the DB for the top-bar health pills —
// this route doesn't attempt to contact LinkedIn/Naukri itself (that's the
// worker's job); it just surfaces whatever PortalSession rows already say.
//
// Response 200: {
//   ollama: { ok: boolean, detail?: string },
//   smtp: { ok: boolean, detail?: string },
//   portals: Array<{ platform: string, status: string, cooldownUntil: string|null, cooldownReason: string|null }>
// }

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { pingOllama } from "@/lib/ollama";
import { pingSmtp } from "@/lib/mailer";

export async function GET() {
  const [ollama, smtp, portalSessions] = await Promise.all([
    pingOllama(),
    pingSmtp(),
    prisma.portalSession.findMany(),
  ]);

  const portals = portalSessions.map((p) => ({
    platform: p.platform,
    status: p.status,
    cooldownUntil: p.cooldownUntil ? p.cooldownUntil.toISOString() : null,
    cooldownReason: p.cooldownReason,
    accountLabel: p.accountLabel,
    lastVerifiedAt: p.lastVerifiedAt ? p.lastVerifiedAt.toISOString() : null,
  }));

  return NextResponse.json({ ollama, smtp, portals });
}
