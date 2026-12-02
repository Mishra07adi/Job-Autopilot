// GET /api/emails                 -> list all cold emails
// GET /api/emails?id=<id>          -> single cold email
// GET /api/emails?jobId=<id>       -> emails for one job
// GET /api/emails?status=draft     -> filter by status (draft|sent|failed)
// PATCH /api/emails?id=<id>        -> update subject/body/status (e.g. manual edit before send)
// DELETE /api/emails?id=<id>       -> delete a cold email
//
// GET (list) response 200: { coldEmails: ColdEmail[] }
// GET (single) response 200: { coldEmail: ColdEmail }
// PATCH body: { subject?: string, body?: string, status?: "draft"|"sent"|"failed" }
// PATCH response 200: { coldEmail: ColdEmail }
// DELETE response 200: { ok: true }
// 400/404: { error: string }

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";

const VALID_STATUSES = ["draft", "sent", "failed"];

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const idParam = searchParams.get("id");

  if (idParam !== null) {
    const id = Number(idParam);
    if (!Number.isInteger(id)) return jsonError("Invalid 'id' query param.", 400);
    const coldEmail = await prisma.coldEmail.findUnique({ where: { id } });
    if (!coldEmail) return jsonError("ColdEmail not found.", 404);
    return NextResponse.json({ coldEmail });
  }

  const jobIdParam = searchParams.get("jobId");
  const status = searchParams.get("status");
  const where: Record<string, unknown> = {};
  if (jobIdParam !== null) {
    const jobId = Number(jobIdParam);
    if (!Number.isInteger(jobId)) return jsonError("Invalid 'jobId' query param.", 400);
    where.jobId = jobId;
  }
  if (status) where.status = status;

  const coldEmails = await prisma.coldEmail.findMany({
    where,
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ coldEmails });
}

export async function PATCH(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = Number(searchParams.get("id"));
  if (!Number.isInteger(id)) return jsonError("Missing or invalid 'id' query param.", 400);

  const existing = await prisma.coldEmail.findUnique({ where: { id } });
  if (!existing) return jsonError("ColdEmail not found.", 404);

  let body: { subject?: unknown; body?: unknown; status?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
  }

  const data: Record<string, unknown> = {};
  if (body.subject !== undefined) {
    if (typeof body.subject !== "string") return jsonError("'subject' must be a string.", 400);
    data.subject = body.subject;
  }
  if (body.body !== undefined) {
    if (typeof body.body !== "string") return jsonError("'body' must be a string.", 400);
    data.body = body.body;
  }
  if (body.status !== undefined) {
    if (typeof body.status !== "string" || !VALID_STATUSES.includes(body.status)) {
      return jsonError(`'status' must be one of: ${VALID_STATUSES.join(", ")}`, 400);
    }
    data.status = body.status;
    if (body.status === "sent") data.sentAt = new Date();
  }

  const coldEmail = await prisma.coldEmail.update({ where: { id }, data });
  return NextResponse.json({ coldEmail });
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = Number(searchParams.get("id"));
  if (!Number.isInteger(id)) return jsonError("Missing or invalid 'id' query param.", 400);

  const existing = await prisma.coldEmail.findUnique({ where: { id } });
  if (!existing) return jsonError("ColdEmail not found.", 404);

  await prisma.coldEmail.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
