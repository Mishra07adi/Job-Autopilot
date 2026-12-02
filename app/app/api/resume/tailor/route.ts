// POST /api/resume/tailor
// Body: { resumeId: number, acceptedSuggestionIds: string[] }
// Applies the accepted suggestions (matched by id against resume.aiSuggestions)
// by rewriting the referenced sections via Ollama (fed as plain text, see
// lib/resume-format.ts). Stores the full tailored resume as plain text in
// Resume.tailoredText, sets status "tailored".
//
// Response 200: { resume: Resume, tailoredText: string, rewrittenSections: Record<string,string> }
// Response 404: { error: string } — resumeId not found
// Response 400: { error: string } — bad input / no matching suggestions

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";
import { tailorResume } from "@/lib/resume-tailor";
import { normalizeParsedResume, type ResumeSuggestion } from "@/lib/resume-types";

export async function POST(req: NextRequest) {
  let body: { resumeId?: unknown; acceptedSuggestionIds?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
  }

  const resumeId = Number(body.resumeId);
  if (!Number.isInteger(resumeId)) {
    return jsonError("Missing or invalid 'resumeId'.", 400);
  }
  if (!Array.isArray(body.acceptedSuggestionIds)) {
    return jsonError("Missing or invalid 'acceptedSuggestionIds' (expected string[]).", 400);
  }
  const acceptedIds = new Set(body.acceptedSuggestionIds.map(String));

  const resume = await prisma.resume.findUnique({ where: { id: resumeId } });
  if (!resume) return jsonError("Resume not found.", 404);

  const parsedData = normalizeParsedResume(JSON.parse(resume.parsedData));
  let allSuggestions: ResumeSuggestion[] = [];
  try {
    allSuggestions = JSON.parse(resume.aiSuggestions);
  } catch {
    allSuggestions = [];
  }

  const acceptedSuggestions = allSuggestions.filter((s) => acceptedIds.has(s.id));
  if (acceptedSuggestions.length === 0) {
    return jsonError("No matching suggestions found for the given acceptedSuggestionIds.", 400);
  }

  const result = await tailorResume(parsedData, acceptedSuggestions);

  const updated = await prisma.resume.update({
    where: { id: resumeId },
    data: {
      tailoredText: result.tailoredText,
      status: "tailored",
    },
  });

  return NextResponse.json({
    resume: {
      ...updated,
      parsedData,
      aiSuggestions: allSuggestions,
    },
    tailoredText: result.tailoredText,
    rewrittenSections: result.rewrittenSections,
  });
}
