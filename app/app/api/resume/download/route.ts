// GET /api/resume/download?id=<resumeId>&format=docx|txt
// Downloads the tailored resume (falls back to the original formatted parsedData
// if the resume has not been tailored yet) as a real .docx or plain .txt file.
//
// Response 200: binary file (Content-Disposition: attachment)
// Response 400: { error: string } — missing/invalid params
// Response 404: { error: string } — resume not found

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, sanitizeFilenamePart } from "@/lib/api-helpers";
import { formatResumePlainText } from "@/lib/resume-format";
import { renderResumeDocx } from "@/lib/resume-docx";
import { normalizeParsedResume } from "@/lib/resume-types";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = Number(searchParams.get("id"));
  const format = (searchParams.get("format") ?? "docx").toLowerCase();

  if (!Number.isInteger(id)) return jsonError("Missing or invalid 'id' query param.", 400);
  if (format !== "docx" && format !== "txt") {
    return jsonError("Invalid 'format' query param. Must be 'docx' or 'txt'.", 400);
  }

  const resume = await prisma.resume.findUnique({ where: { id } });
  if (!resume) return jsonError("Resume not found.", 404);

  const text =
    resume.tailoredText && resume.tailoredText.trim()
      ? resume.tailoredText
      : formatResumePlainText(normalizeParsedResume(JSON.parse(resume.parsedData)));

  const baseName = sanitizeFilenamePart(resume.fileName.replace(/\.[^.]+$/, "") || "resume");

  if (format === "txt") {
    return new NextResponse(text, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${baseName}-tailored.txt"`,
      },
    });
  }

  const docxBuffer = await renderResumeDocx(text, baseName);
  return new NextResponse(new Uint8Array(docxBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${baseName}-tailored.docx"`,
    },
  });
}
