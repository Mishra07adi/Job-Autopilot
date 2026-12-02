// GET /api/automation/runs
// Lists AutomationRun rows (one per pipeline step the worker executed), newest
// first — used by the Dashboard's recent-activity feed. GET /api/stats also
// includes a handful of recent runs inline, but the Dashboard wants its own
// dedicated, more complete feed, so this is a separate endpoint rather than
// overloading /api/stats's response shape. Added during integration (Dev-UI
// assumed this existed; nobody had been assigned to build it).
//
// Response 200: { runs: AutomationRun[] }

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const limitParam = Number(searchParams.get("limit"));
  const take = Number.isInteger(limitParam) && limitParam > 0 ? Math.min(limitParam, 200) : 50;

  const runs = await prisma.automationRun.findMany({
    orderBy: { createdAt: "desc" },
    take,
  });

  return NextResponse.json({ runs });
}
