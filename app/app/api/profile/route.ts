// GET /api/profile
//   Returns the single CandidateProfile row (this app assumes one candidate
//   per installation — a personal project, not multi-tenant). Returns
//   { profile: null } if none has been created yet.
//
// POST /api/profile
//   Upserts the CandidateProfile: if one exists, updates it; otherwise creates it.
//   Body: Partial<CandidateProfile> (all fields optional except nothing is
//   strictly required — fullName/email etc. may be filled in incrementally).
//
// Response 200 (GET): { profile: CandidateProfile | null }
// Response 200 (POST): { profile: CandidateProfile }
// Response 400: { error: string }

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";

const STRING_FIELDS = [
  "fullName",
  "email",
  "phone",
  "currentCtc",
  "expectedCtc",
  "noticePeriodDays",
  "totalExperienceYears",
  "currentLocation",
  "preferredLocations",
  "workAuthorization",
] as const;

export async function GET() {
  const profile = await prisma.candidateProfile.findFirst({ orderBy: { id: "asc" } });
  return NextResponse.json({ profile });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
  }

  const data: Record<string, unknown> = {};

  if (body.resumeId !== undefined) {
    const resumeId = body.resumeId === null ? null : Number(body.resumeId);
    if (resumeId !== null && !Number.isInteger(resumeId)) {
      return jsonError("Invalid 'resumeId'.", 400);
    }
    data.resumeId = resumeId;
  }

  for (const field of STRING_FIELDS) {
    if (body[field] !== undefined) {
      if (body[field] !== null && typeof body[field] !== "string") {
        return jsonError(`'${field}' must be a string or null.`, 400);
      }
      data[field] = body[field];
    }
  }

  if (body.willingToRelocate !== undefined) {
    if (typeof body.willingToRelocate !== "boolean") {
      return jsonError("'willingToRelocate' must be a boolean.", 400);
    }
    data.willingToRelocate = body.willingToRelocate;
  }

  if (body.customAnswersJson !== undefined) {
    if (typeof body.customAnswersJson === "object" && body.customAnswersJson !== null) {
      data.customAnswersJson = JSON.stringify(body.customAnswersJson);
    } else if (typeof body.customAnswersJson === "string") {
      data.customAnswersJson = body.customAnswersJson;
    } else {
      return jsonError("'customAnswersJson' must be an object or JSON string.", 400);
    }
  }

  const existing = await prisma.candidateProfile.findFirst({ orderBy: { id: "asc" } });

  const profile = existing
    ? await prisma.candidateProfile.update({ where: { id: existing.id }, data })
    : await prisma.candidateProfile.create({ data });

  return NextResponse.json({ profile });
}
