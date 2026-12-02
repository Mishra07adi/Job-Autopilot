// GET /api/jobs                      -> list jobs, optional filters
// GET /api/jobs?id=<id>               -> single job with hrContacts/coldEmails/applications
// GET /api/jobs?resumeId=<id>         -> jobs for one resume
// GET /api/jobs?status=matched        -> filter by status (matched|applied|skipped|failed)
// GET /api/jobs?source=remoteok       -> filter by source
// DELETE /api/jobs?id=<id>            -> delete a job (cascades hrContacts/coldEmails/applications)
//
// GET (list) response 200: { jobs: Job[] }  (no relations included, for list perf)
// GET (single) response 200: { job: Job & { hrContacts, coldEmails, applications } }
// DELETE response 200: { ok: true }
// 400/404: { error: string }

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const idParam = searchParams.get("id");

  if (idParam !== null) {
    const id = Number(idParam);
    if (!Number.isInteger(id)) return jsonError("Invalid 'id' query param.", 400);
    const job = await prisma.job.findUnique({
      where: { id },
      include: { hrContacts: true, coldEmails: true, applications: true },
    });
    if (!job) return jsonError("Job not found.", 404);
    return NextResponse.json({ job });
  }

  const resumeIdParam = searchParams.get("resumeId");
  const status = searchParams.get("status");
  const source = searchParams.get("source");

  const where: Record<string, unknown> = {};
  if (resumeIdParam !== null) {
    const resumeId = Number(resumeIdParam);
    if (!Number.isInteger(resumeId)) return jsonError("Invalid 'resumeId' query param.", 400);
    where.resumeId = resumeId;
  }
  if (status) where.status = status;
  if (source) where.source = source;

  const jobs = await prisma.job.findMany({
    where,
    orderBy: [{ relevanceScore: "desc" }, { createdAt: "desc" }],
  });
  return NextResponse.json({ jobs });
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = Number(searchParams.get("id"));
  if (!Number.isInteger(id)) return jsonError("Missing or invalid 'id' query param.", 400);

  const existing = await prisma.job.findUnique({ where: { id } });
  if (!existing) return jsonError("Job not found.", 404);

  // Delete dependent rows first (no onDelete: Cascade declared in schema).
  await prisma.$transaction([
    prisma.applicationAttempt.deleteMany({ where: { jobId: id } }),
    prisma.coldEmail.deleteMany({ where: { jobId: id } }),
    prisma.hRContact.deleteMany({ where: { jobId: id } }),
    prisma.job.delete({ where: { id } }),
  ]);

  return NextResponse.json({ ok: true });
}
