// POST /api/emails/send
// Body: { coldEmailId: number, to?: string }
//   - `to` overrides the recipient address. If omitted, falls back to the
//     associated HRContact's email (coldEmail.contactId -> HRContact.email).
//     If there is no contactId and no `to` override, returns 400.
// Sends the ColdEmail via Nodemailer/Gmail SMTP (lib/mailer.ts), attaching the
// candidate's tailored resume as a .docx (falls back to the originally
// uploaded file bytes if tailoring hasn't happened yet). On success marks the
// ColdEmail status "sent" + sets sentAt; on failure marks status "failed" and
// returns the error.
//
// Response 200: { coldEmail: ColdEmail, messageId: string }
// Response 400: { error: string } — no recipient resolvable, or SMTP not configured
// Response 404: { error: string } — coldEmailId not found
// Response 502: { error: string } — SMTP send failed (coldEmail marked "failed")

import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";
import { sendEmail } from "@/lib/mailer";
import { formatResumePlainText } from "@/lib/resume-format";
import { renderResumeDocx } from "@/lib/resume-docx";
import { normalizeParsedResume } from "@/lib/resume-types";

export async function POST(req: NextRequest) {
  let body: { coldEmailId?: unknown; to?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
  }

  const coldEmailId = Number(body.coldEmailId);
  if (!Number.isInteger(coldEmailId)) return jsonError("Missing or invalid 'coldEmailId'.", 400);

  const coldEmail = await prisma.coldEmail.findUnique({ where: { id: coldEmailId } });
  if (!coldEmail) return jsonError("ColdEmail not found.", 404);

  const job = await prisma.job.findUnique({ where: { id: coldEmail.jobId }, include: { resume: true } });
  if (!job) return jsonError("Associated job not found.", 404);

  let to = typeof body.to === "string" && body.to.trim() ? body.to.trim() : null;
  if (!to && coldEmail.contactId) {
    const contact = await prisma.hRContact.findUnique({ where: { id: coldEmail.contactId } });
    to = contact?.email ?? null;
  }
  if (!to) {
    return jsonError("No recipient email resolvable (pass 'to' or set a contactId with an email on the ColdEmail).", 400);
  }

  // Build resume attachment: prefer tailored text rendered as docx; fall back
  // to the original uploaded file bytes if no tailoring has happened yet.
  let attachment: { filename: string; content: Buffer; contentType?: string };
  try {
    if (job.resume.tailoredText && job.resume.tailoredText.trim()) {
      const docxBuffer = await renderResumeDocx(
        job.resume.tailoredText,
        job.resume.fileName.replace(/\.[^.]+$/, "") || "resume"
      );
      attachment = {
        filename: `${job.resume.fileName.replace(/\.[^.]+$/, "") || "resume"}-tailored.docx`,
        content: docxBuffer,
        contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      };
    } else {
      const parsedData = normalizeParsedResume(JSON.parse(job.resume.parsedData));
      const hasOriginalFile = job.resume.filePath && path.isAbsolute(job.resume.filePath);
      if (hasOriginalFile) {
        const original = await readFile(job.resume.filePath);
        attachment = { filename: job.resume.fileName, content: original };
      } else {
        const docxBuffer = await renderResumeDocx(formatResumePlainText(parsedData), job.resume.fileName);
        attachment = {
          filename: `${job.resume.fileName.replace(/\.[^.]+$/, "") || "resume"}.docx`,
          content: docxBuffer,
          contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        };
      }
    }
  } catch (err) {
    return jsonError(
      `Failed to prepare resume attachment: ${err instanceof Error ? err.message : String(err)}`,
      500
    );
  }

  try {
    const result = await sendEmail({
      to,
      subject: coldEmail.subject,
      text: coldEmail.body,
      attachments: [attachment],
    });

    const updated = await prisma.coldEmail.update({
      where: { id: coldEmailId },
      data: { status: "sent", sentAt: new Date() },
    });

    return NextResponse.json({ coldEmail: updated, messageId: result.messageId });
  } catch (err) {
    await prisma.coldEmail.update({
      where: { id: coldEmailId },
      data: { status: "failed" },
    });
    return jsonError(
      `Failed to send email: ${err instanceof Error ? err.message : String(err)}`,
      502
    );
  }
}
