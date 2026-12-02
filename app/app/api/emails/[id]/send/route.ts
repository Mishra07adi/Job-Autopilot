// POST /api/emails/[id]/send
// Compatibility route for the Dev-UI emails page, which calls this path-param
// form with no request body. Same behavior as POST /api/emails/send (shared
// logic in lib/send-cold-email.ts), just with coldEmailId taken from the URL.
//
// Response 200: { coldEmail: ColdEmail, messageId: string }
// Response 400/404/502: { error: string } — see lib/send-cold-email.ts

import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import { sendColdEmailById, SendColdEmailError } from "@/lib/send-cold-email";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const coldEmailId = Number(id);
  if (!Number.isInteger(coldEmailId)) return jsonError("Invalid email id in path.", 400);

  try {
    const result = await sendColdEmailById(coldEmailId);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof SendColdEmailError) return jsonError(err.message, err.status);
    return jsonError(err instanceof Error ? err.message : "Failed to send email", 500);
  }
}
