// GET /api/stats
// Dashboard summary counts.
//
// Response 200: {
//   resumes: number,
//   jobsByStatus: { matched: number, applied: number, skipped: number, failed: number },
//   appliedCount: number,
//   contacts: number,
//   emails: { draft: number, sent: number, failed: number },
//   recentRuns: AutomationRun[]   // last 10, newest first
// }

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET() {
  const [
    resumeCount,
    jobsByStatusRaw,
    contactCount,
    emailsByStatusRaw,
    recentRuns,
  ] = await Promise.all([
    prisma.resume.count(),
    prisma.job.groupBy({ by: ["status"], _count: { status: true } }),
    prisma.hRContact.count(),
    prisma.coldEmail.groupBy({ by: ["status"], _count: { status: true } }),
    prisma.automationRun.findMany({ orderBy: { createdAt: "desc" }, take: 10 }),
  ]);

  const jobsByStatus = { matched: 0, applied: 0, skipped: 0, failed: 0 };
  for (const row of jobsByStatusRaw) {
    if (row.status in jobsByStatus) {
      jobsByStatus[row.status as keyof typeof jobsByStatus] = row._count.status;
    }
  }

  const emails = { draft: 0, sent: 0, failed: 0 };
  for (const row of emailsByStatusRaw) {
    if (row.status in emails) {
      emails[row.status as keyof typeof emails] = row._count.status;
    }
  }

  return NextResponse.json({
    resumes: resumeCount,
    jobsByStatus,
    appliedCount: jobsByStatus.applied,
    contacts: contactCount,
    emails,
    recentRuns,
  });
}
