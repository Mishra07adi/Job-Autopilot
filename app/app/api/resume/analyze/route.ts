// POST /api/resume/analyze
// Body: { resumeId: number }
// Runs ATS analysis via Ollama on the resume's parsedData, stores atsScore +
// aiSuggestions, sets status "analyzed".
//
// Response 200: { resume: Resume } (parsedData/aiSuggestions as parsed objects)
// Response 404: { error: string }  — resumeId not found
// Response 400: { error: string }  — bad input

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";
import { analyzeResume } from "@/lib/resume-analyze";
import { normalizeParsedResume } from "@/lib/resume-types";

export async function POST(req: NextRequest) {
  let body: { resumeId?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
  }

  const resumeId = Number(body.resumeId);
  if (!Number.isInteger(resumeId)) {
    return jsonError("Missing or invalid 'resumeId'.", 400);
  }

  const resume = await prisma.resume.findUnique({ where: { id: resumeId } });
  if (!resume) return jsonError("Resume not found.", 404);

  const parsedData = normalizeParsedResume(JSON.parse(resume.parsedData));
  const analysis = await analyzeResume(parsedData);

  const updated = await prisma.resume.update({
    where: { id: resumeId },
    data: {
      atsScore: analysis.atsScore,
      aiSuggestions: JSON.stringify(analysis.suggestions),
      status: "analyzed",
    },
  });

  return NextResponse.json({
    resume: {
      ...updated,
      parsedData,
      aiSuggestions: analysis.suggestions,
    },
  });
}
