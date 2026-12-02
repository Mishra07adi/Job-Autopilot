// GET /api/resume            -> list all resumes (summary, no rawText/parsedData bloat)
// GET /api/resume?id=<id>    -> single resume, full detail (parsedData/aiSuggestions parsed)
// DELETE /api/resume?id=<id> -> delete a resume (cascades not enforced by DB; Jobs referencing
//                                 it are left as-is unless caller also deletes them)
//
// GET (list) response 200: { resumes: Array<Omit<Resume,'rawText'|'parsedData'|'aiSuggestions'|'tailoredText'> & { atsScore, status }> }
// GET (single) response 200: { resume: Resume & { parsedData: object, aiSuggestions: object[] } }
// DELETE response 200: { ok: true }
// 404: { error: string }

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const idParam = searchParams.get("id");

  if (idParam !== null) {
    const id = Number(idParam);
    if (!Number.isInteger(id)) return jsonError("Invalid 'id' query param.", 400);
    const resume = await prisma.resume.findUnique({ where: { id } });
    if (!resume) return jsonError("Resume not found.", 404);
    return NextResponse.json({
      resume: {
        ...resume,
        parsedData: JSON.parse(resume.parsedData),
        aiSuggestions: JSON.parse(resume.aiSuggestions),
      },
    });
  }

  const resumes = await prisma.resume.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      fileName: true,
      atsScore: true,
      status: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  return NextResponse.json({ resumes });
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = Number(searchParams.get("id"));
  if (!Number.isInteger(id)) return jsonError("Missing or invalid 'id' query param.", 400);

  const existing = await prisma.resume.findUnique({ where: { id } });
  if (!existing) return jsonError("Resume not found.", 404);

  await prisma.resume.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
