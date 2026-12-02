// POST /api/resumes/[id]/tailor
// Body: { acceptedSuggestionIds: string[] }
// Compatibility route for the Dev-UI resume page, which calls this path-param form.
// Same logic as POST /api/resume/tailor (Dev-Core's original contract, id+ids both in
// the body there); id is taken from the URL path here instead.
//
// Response 200: { resume: Resume, tailoredText: string, rewrittenSections: Record<string,string> }
// Response 400/404: { error: string }

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";
import { tailorResume } from "@/lib/resume-tailor";
import { normalizeParsedResume, type ResumeSuggestion } from "@/lib/resume-types";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: idParam } = await params;
  const resumeId = Number(idParam);
  if (!Number.isInteger(resumeId)) return jsonError("Invalid resume id in path.", 400);

  let body: { acceptedSuggestionIds?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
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
    data: { tailoredText: result.tailoredText, status: "tailored" },
  });

  return NextResponse.json({
    resume: { ...updated, parsedData, aiSuggestions: allSuggestions },
    tailoredText: result.tailoredText,
    rewrittenSections: result.rewrittenSections,
  });
}
