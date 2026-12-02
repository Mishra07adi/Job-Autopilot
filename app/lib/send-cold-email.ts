// lib/send-cold-email.ts
// Shared logic for actually sending a drafted ColdEmail, extracted so both
// POST /api/emails/send (body-based, Dev-Core's original contract) and
// POST /api/emails/[id]/send (path-param based, what Dev-UI's emails page
// actually calls) can share one implementation instead of duplicating it.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/mailer";
import { formatResumePlainText } from "@/lib/resume-format";
import { renderResumeDocx } from "@/lib/resume-docx";
import { normalizeParsedResume } from "@/lib/resume-types";

export class SendColdEmailError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function sendColdEmailById(coldEmailId: number, toOverride?: string | null) {
  const coldEmail = await prisma.coldEmail.findUnique({ where: { id: coldEmailId } });
  if (!coldEmail) throw new SendColdEmailError("ColdEmail not found.", 404);

  const job = await prisma.job.findUnique({ where: { id: coldEmail.jobId }, include: { resume: true } });
  if (!job) throw new SendColdEmailError("Associated job not found.", 404);

  let to = toOverride && toOverride.trim() ? toOverride.trim() : null;
  if (!to && coldEmail.contactId) {
    const contact = await prisma.hRContact.findUnique({ where: { id: coldEmail.contactId } });
    to = contact?.email ?? null;
  }
  if (!to) {
    throw new SendColdEmailError(
      "No recipient email resolvable (pass 'to' or set a contactId with an email on the ColdEmail).",
      400
    );
  }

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
    throw new SendColdEmailError(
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

    return { coldEmail: updated, messageId: result.messageId };
  } catch (err) {
    await prisma.coldEmail.update({
      where: { id: coldEmailId },
      data: { status: "failed" },
    });
    throw new SendColdEmailError(
      `Failed to send email: ${err instanceof Error ? err.message : String(err)}`,
      502
    );
  }
}
