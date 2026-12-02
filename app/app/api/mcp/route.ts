// POST /api/mcp
// Body: { platform: "linkedin"|"naukri", action: "open_login"|"verify" }
// Bridge route for the Connections page's Login/Verify buttons. The web app
// never opens a browser itself (that's the worker's job, by design — see
// ARCHITECTURE.md's "why two processes" section) — this just queues an
// AutomationTask that the worker's queue consumer picks up within ~10s and
// dispatches to startLoginFlow()/verifySession() in worker/src/linkedin.ts or
// worker/src/naukri.ts. Added during integration (neither Dev-Core nor
// Dev-Worker had been assigned to build this specific bridge).
//
// "open_login" -> AutomationTask{type:"open_login"}, opens a visible browser
//   window on the machine the worker runs on; the human completes login there.
// "verify" -> AutomationTask{type:"verify_session"}, checks the session and
//   updates PortalSession.status — poll GET /api/connections afterward to see
//   the result (this route responds as soon as the task is queued, not once
//   the worker has actually finished it).
//
// Response 200: { task: AutomationTask }
// Response 400: { error: string }

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";

const VALID_PLATFORMS = ["linkedin", "naukri"];
const ACTION_TO_TASK_TYPE: Record<string, string> = {
  open_login: "open_login",
  verify: "verify_session",
};

export async function POST(req: NextRequest) {
  let body: { platform?: unknown; action?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("Request body must be valid JSON.", 400);
  }

  const platform = typeof body.platform === "string" ? body.platform : "";
  if (!VALID_PLATFORMS.includes(platform)) {
    return jsonError(`'platform' must be one of: ${VALID_PLATFORMS.join(", ")}`, 400);
  }

  const action = typeof body.action === "string" ? body.action : "";
  const taskType = ACTION_TO_TASK_TYPE[action];
  if (!taskType) {
    return jsonError(`'action' must be one of: ${Object.keys(ACTION_TO_TASK_TYPE).join(", ")}`, 400);
  }

  const task = await prisma.automationTask.create({
    data: { type: taskType, platform, status: "pending" },
  });

  return NextResponse.json({ task });
}
