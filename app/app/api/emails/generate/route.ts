// POST /api/emails/generate
// Body: { jobId: number, contactId?: number }
// Drafts a personalized cold email for the given Job (+ optional HRContact)
// using the Job's resume, via Ollama. Rules enforced (see lib/cold-email.ts):
//   - body always opens "Dear Sir/Madam,"
//   - hiring company name never appears in the body (subject line may)
//   - candidate's own past employers may be cited
//   - signature block built from the candidate's real parsed contact info
// Stores the result as a new ColdEmail row with status "draft".
//
// Response 200: { coldEmail: ColdEmail }
// Response 400: { error: string }
// Response 404: { error: string } — jobId (or contactId) not found

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";
import { generateColdEmail } from "@/lib/cold-email";
import { normalizeParsedResume } from "@/lib/resume-types";

export async function POST(req: NextRequest) {
  let body: { jobId?: unknown; contactId?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
  }

  const jobId = Number(body.jobId);
  if (!Number.isInteger(jobId)) return jsonError("Missing or invalid 'jobId'.", 400);

  const job = await prisma.job.findUnique({ where: { id: jobId }, include: { resume: true } });
  if (!job) return jsonError("Job not found.", 404);

  let contactId: number | null = null;
  let contact: { name: string | null; role: string | null } | null = null;
  if (body.contactId !== undefined && body.contactId !== null) {
    contactId = Number(body.contactId);
    if (!Number.isInteger(contactId)) return jsonError("Invalid 'contactId'.", 400);
    const hrContact = await prisma.hRContact.findUnique({ where: { id: contactId } });
    if (!hrContact || hrContact.jobId !== jobId) {
      return jsonError("HRContact not found for this job.", 404);
    }
    contact = { name: hrContact.name, role: hrContact.role };
  }

  const parsedData = normalizeParsedResume(JSON.parse(job.resume.parsedData));

  const drafted = await generateColdEmail(
    { title: job.title, company: job.company, description: job.description },
    contact,
    parsedData
  );

  const coldEmail = await prisma.coldEmail.create({
    data: {
      jobId,
      contactId,
      subject: drafted.subject,
      body: drafted.body,
      status: "draft",
    },
  });

  return NextResponse.json({ coldEmail });
}
