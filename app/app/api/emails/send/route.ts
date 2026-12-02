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
//
// See also: POST /api/emails/[id]/send — same logic (lib/send-cold-email.ts),
// id taken from the path instead of the body, since that's what the Dev-UI
// emails page actually calls.

import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import { sendColdEmailById, SendColdEmailError } from "@/lib/send-cold-email";

export async function POST(req: NextRequest) {
  let body: { coldEmailId?: unknown; to?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
  }

  const coldEmailId = Number(body.coldEmailId);
  if (!Number.isInteger(coldEmailId)) return jsonError("Missing or invalid 'coldEmailId'.", 400);

  const to = typeof body.to === "string" ? body.to : undefined;

  try {
    const result = await sendColdEmailById(coldEmailId, to);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof SendColdEmailError) return jsonError(err.message, err.status);
    return jsonError(err instanceof Error ? err.message : "Failed to send email", 500);
  }
}
