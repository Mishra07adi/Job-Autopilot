// GET /api/resumes/[id]/download?format=docx|txt   (format defaults to docx)
// Compatibility route for the Dev-UI resume page, which links directly to this
// path-param form. Same rendering logic as GET /api/resume/download?id=&format=
// (Dev-Core's original contract), just with id taken from the URL path.

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, sanitizeFilenamePart } from "@/lib/api-helpers";
import { formatResumePlainText } from "@/lib/resume-format";
import { renderResumeDocx } from "@/lib/resume-docx";
import { normalizeParsedResume } from "@/lib/resume-types";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id: idParam } = await params;
  const id = Number(idParam);
  const format = (req.nextUrl.searchParams.get("format") ?? "docx").toLowerCase();

  if (!Number.isInteger(id)) return jsonError("Invalid resume id in path.", 400);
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
