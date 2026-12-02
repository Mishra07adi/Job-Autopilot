// GET /api/connections
// Compatibility route: the Dev-UI Connections and Automation pages call this
// directly rather than extracting `.portals` from GET /api/health (which also
// pings Ollama/SMTP — unnecessary overhead for a page that just wants portal
// status). Returns the same PortalSession rows, under a `sessions` key to
// match what those pages expect.
//
// Response 200: { sessions: PortalSession[] }

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
  const sessions = await prisma.portalSession.findMany();
  return NextResponse.json({ sessions });
}
