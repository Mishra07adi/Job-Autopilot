// GET /api/applications               -> list all ApplicationAttempt rows (newest first)
// GET /api/applications?jobId=<id>     -> filter by job
// GET /api/applications?status=<s>     -> filter by status
// GET /api/applications?platform=<p>   -> filter by platform (linkedin|naukri)
//
// This endpoint was missing from the original build — ApplicationAttempt rows are
// written by the worker (worker/src/linkedin.ts, worker/src/naukri.ts) but nothing
// exposed them for the dashboard/Applications page to read. Added during integration.
//
// Response 200: { applications: ApplicationAttempt[] } (each includes a `job` summary)
// Response 400: { error: string }

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const jobIdParam = searchParams.get("jobId");
  const status = searchParams.get("status");
  const platform = searchParams.get("platform");

  const where: Record<string, unknown> = {};
  if (jobIdParam !== null) {
    const jobId = Number(jobIdParam);
    if (!Number.isInteger(jobId)) return jsonError("Invalid 'jobId' query param.", 400);
    where.jobId = jobId;
  }
  if (status) where.status = status;
  if (platform) where.platform = platform;

  const applications = await prisma.applicationAttempt.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { job: { select: { id: true, title: true, company: true, url: true } } },
  });

  return NextResponse.json({ applications });
}
