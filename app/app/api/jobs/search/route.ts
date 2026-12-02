// POST /api/jobs/search
// Body: { resumeId: number, query?: string, mode?: "sync" | "task" }
//
// mode "sync" (default): runs the safe-tier discovery pipeline (RemoteOK +
//   Google Jobs -> dedup -> Ollama relevance scoring -> save Job rows)
//   synchronously and returns the result immediately. This is the safe tier
//   (module 2) — low risk, no browser automation, fast enough to run inline.
//
// mode "task": instead of running inline, inserts an AutomationTask row with
//   type "search_safe" and status "pending" for a background runner/worker to
//   pick up later (useful if the UI wants a fire-and-forget "search later" /
//   to let the daily cron handle it instead of blocking a request).
//
// Response 200 (sync): { mode: "sync", result: { created, skippedDuplicates, skippedLowRelevance, errors } }
// Response 200 (task): { mode: "task", task: AutomationTask }
// Response 400: { error: string }
// Response 404: { error: string } — resumeId not found

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";
import { runSafeJobSearch } from "@/lib/job-search";

export async function POST(req: NextRequest) {
  let body: { resumeId?: unknown; query?: unknown; mode?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
  }

  const resumeId = Number(body.resumeId);
  if (!Number.isInteger(resumeId)) {
    return jsonError("Missing or invalid 'resumeId'.", 400);
  }
  const query = typeof body.query === "string" ? body.query : undefined;
  const mode = body.mode === "task" ? "task" : "sync";

  const resume = await prisma.resume.findUnique({ where: { id: resumeId } });
  if (!resume) return jsonError("Resume not found.", 404);

  if (mode === "task") {
    const task = await prisma.automationTask.create({
      data: {
        type: "search_safe",
        resumeId,
        payloadJson: JSON.stringify({ query }),
        status: "pending",
      },
    });
    return NextResponse.json({ mode: "task", task });
  }

  try {
    const result = await runSafeJobSearch({ resumeId, query });
    return NextResponse.json({ mode: "sync", result });
  } catch (err) {
    return jsonError(
      `Job search failed: ${err instanceof Error ? err.message : String(err)}`,
      500
    );
  }
}
