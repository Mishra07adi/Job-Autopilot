// GET /api/contacts              -> list all HRContact rows (newest first)
// GET /api/contacts?jobId=<id>    -> filter by job
//
// HRContact rows are written by the worker's LinkedIn-post scanning
// (worker/src/linkedin.ts scanPostsForHrLeads) and by Dev-Core's safe job
// discovery when a listing itself includes a contact email. This endpoint was
// missing from the original build — added during integration so the Emails
// page (which needs the contact list to pick a recipient when generating a
// cold email) has something to call.
//
// Response 200: { contacts: HRContact[] } (each includes a `job` summary)
// Response 400: { error: string }

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const jobIdParam = searchParams.get("jobId");

  const where: Record<string, unknown> = {};
  if (jobIdParam !== null) {
    const jobId = Number(jobIdParam);
    if (!Number.isInteger(jobId)) return jsonError("Invalid 'jobId' query param.", 400);
    where.jobId = jobId;
  }

  const contacts = await prisma.hRContact.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { job: { select: { id: true, title: true, company: true } } },
  });

  return NextResponse.json({ contacts });
}
