// GET /api/automation                  -> list AutomationTask rows (newest first)
// GET /api/automation?status=pending    -> filter by status
// GET /api/automation?type=search_safe  -> filter by type
//
// POST /api/automation
//   Body: { type: string, platform?: string, resumeId?: number, jobId?: number, payload?: object }
//   Inserts a new AutomationTask row with status "pending" — this is how
//   Dev-UI's "search now" / "run now" buttons request on-demand work. The web
//   app does NOT process these rows itself (except the safe-tier synchronous
//   fallback in POST /api/jobs/search) — the worker's queue consumer claims
//   and processes pending rows (see ARCHITECTURE.md).
//   Valid `type` values (per ARCHITECTURE.md, plus two added during integration
//   for the Connections page's login/verify buttons — see POST /api/mcp and
//   worker/src/queue.ts): search_safe | search_linkedin | search_naukri |
//   scan_linkedin_posts | send_email | apply | open_login | verify_session
//
// Response 200 (GET): { tasks: AutomationTask[] }
// Response 200 (POST): { task: AutomationTask }
// Response 400: { error: string }

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";

const VALID_TYPES = [
  "search_safe",
  "search_linkedin",
  "search_naukri",
  "scan_linkedin_posts",
  "send_email",
  "apply",
  "open_login",
  "verify_session",
];

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const type = searchParams.get("type");

  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  if (type) where.type = type;

  const tasks = await prisma.automationTask.findMany({
    where,
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ tasks });
}

export async function POST(req: NextRequest) {
  let body: {
    type?: unknown;
    platform?: unknown;
    resumeId?: unknown;
    jobId?: unknown;
    payload?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
  }

  if (typeof body.type !== "string" || !VALID_TYPES.includes(body.type)) {
    return jsonError(`'type' must be one of: ${VALID_TYPES.join(", ")}`, 400);
  }

  let resumeId: number | null = null;
  if (body.resumeId !== undefined && body.resumeId !== null) {
    resumeId = Number(body.resumeId);
    if (!Number.isInteger(resumeId)) return jsonError("Invalid 'resumeId'.", 400);
  }

  let jobId: number | null = null;
  if (body.jobId !== undefined && body.jobId !== null) {
    jobId = Number(body.jobId);
    if (!Number.isInteger(jobId)) return jsonError("Invalid 'jobId'.", 400);
  }

  const platform = typeof body.platform === "string" ? body.platform : null;
  const payloadJson = body.payload !== undefined ? JSON.stringify(body.payload) : "{}";

  const task = await prisma.automationTask.create({
    data: {
      type: body.type,
      platform,
      resumeId,
      jobId,
      payloadJson,
      status: "pending",
    },
  });

  return NextResponse.json({ task });
}
