"use client";

import Link from "next/link";
import {
  ActivityIcon,
  BriefcaseIcon,
  FileTextIcon,
  MailCheckIcon,
  SendIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, EmptyState } from "@/components/shared/async-state";
import { ResumeStatusBadge } from "@/components/shared/status-badge";
import { StatCard, StatCardSkeleton } from "@/components/dashboard/stat-card";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { apiGet } from "@/components/shared/api";
import { useAsyncData } from "@/components/shared/use-async-data";
import type { AutomationRun, ColdEmail, Job, Resume } from "@/components/shared/types";

interface DashboardData {
  resume: Resume | null;
  jobs: Job[];
  applications: { id: number; status: string; createdAt: string }[];
  emailsSentToday: number;
  runs: AutomationRun[];
}

async function loadDashboard(): Promise<DashboardData> {
  const [resumesRes, jobsRes, appsRes, emailsRes, runsRes] = await Promise.all([
    apiGet<Resume[] | { resumes: Resume[] }>("/api/resumes"),
    apiGet<Job[] | { jobs: Job[] }>("/api/jobs"),
    apiGet<{ id: number; status: string; createdAt: string }[] | { applications: { id: number; status: string; createdAt: string }[] }>(
      "/api/applications"
    ),
    apiGet<ColdEmail[] | { emails: ColdEmail[] }>("/api/emails"),
    apiGet<AutomationRun[] | { runs: AutomationRun[] }>("/api/automation/runs"),
  ]);

  // If literally every call failed, surface a single error state rather than five.
  if (!resumesRes.ok && !jobsRes.ok && !appsRes.ok && !emailsRes.ok && !runsRes.ok) {
    throw new Error(resumesRes.error);
  }

  const resumes = resumesRes.ok
    ? Array.isArray(resumesRes.data)
      ? resumesRes.data
      : resumesRes.data.resumes ?? []
    : [];
  const jobs = jobsRes.ok ? (Array.isArray(jobsRes.data) ? jobsRes.data : jobsRes.data.jobs ?? []) : [];
  const applications = appsRes.ok
    ? Array.isArray(appsRes.data)
      ? appsRes.data
      : appsRes.data.applications ?? []
    : [];
  const emails = emailsRes.ok
    ? Array.isArray(emailsRes.data)
      ? emailsRes.data
      : emailsRes.data.emails ?? []
    : [];
  const runs = runsRes.ok ? (Array.isArray(runsRes.data) ? runsRes.data : runsRes.data.runs ?? []) : [];

  const today = new Date().toISOString().slice(0, 10);
  const emailsSentToday = emails.filter(
    (e) => e.status === "sent" && e.sentAt && e.sentAt.slice(0, 10) === today
  ).length;

  const latestResume = [...resumes].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  )[0];

  return {
    resume: latestResume ?? null,
    jobs,
    applications,
    emailsSentToday,
    runs: [...runs]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 8),
  };
}

export default function DashboardPage() {
  const { state, refresh } = useAsyncData(loadDashboard);

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader
        title="Dashboard"
        description="Everything the autopilot has done, and everything it's about to do."
        actions={
          <Button render={<Link href="/jobs" />} nativeButton={false} size="sm">
            <SendIcon className="size-4" />
            Search for jobs
          </Button>
        }
      />

      {state.status === "error" && (
        <ErrorState message={`Dashboard data couldn't load: ${state.error}`} onRetry={refresh} />
      )}

      {state.status === "loading" && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <StatCardSkeleton key={i} />
          ))}
        </div>
      )}

      {state.status === "ready" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Resume"
              icon={<FileTextIcon className="size-4" />}
              value={state.data.resume ? <ResumeStatusBadge status={state.data.resume.status} /> : "none"}
              hint={
                state.data.resume
                  ? `ATS score: ${state.data.resume.atsScore ?? "—"}`
                  : "Upload a resume to get started"
              }
            />
            <StatCard
              label="Jobs matched"
              icon={<BriefcaseIcon className="size-4" />}
              value={state.data.jobs.length}
              hint={`${state.data.jobs.filter((j) => j.status === "matched").length} awaiting action`}
            />
            <StatCard
              label="Pending applications"
              icon={<SendIcon className="size-4" />}
              value={state.data.applications.filter((a) => a.status === "ready_to_submit").length}
              tone="warning"
              hint={`${state.data.applications.filter((a) => a.status === "applied").length} applied total`}
            />
            <StatCard
              label="Emails sent today"
              icon={<MailCheckIcon className="size-4" />}
              value={state.data.emailsSentToday}
              tone="good"
              hint="Cold outreach to HR contacts"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Job pipeline</CardTitle>
                <CardDescription>Status breakdown across every matched job.</CardDescription>
              </CardHeader>
              <CardContent>
                {state.data.jobs.length === 0 ? (
                  <EmptyState
                    icon={<BriefcaseIcon />}
                    title="No jobs yet"
                    description="Trigger a search from the Jobs page once a resume is uploaded."
                    action={
                      <Button render={<Link href="/jobs" />} nativeButton={false} size="sm" variant="outline">
                        Go to Jobs
                      </Button>
                    }
                  />
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {(["matched", "applied", "skipped", "failed"] as const).map((status) => {
                      const count = state.data.jobs.filter((j) => j.status === status).length;
                      return (
                        <div key={status} className="rounded-lg border p-3">
                          <p className="text-xs text-muted-foreground capitalize">{status}</p>
                          <p className="font-heading text-xl font-semibold">{count}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ActivityIcon className="size-4" />
                  Recent activity
                </CardTitle>
                <CardDescription>Latest automation run steps.</CardDescription>
              </CardHeader>
              <CardContent>
                {state.data.runs.length === 0 ? (
                  <EmptyState title="No runs yet" description="The worker hasn't logged any activity yet." />
                ) : (
                  <ActivityFeed runs={state.data.runs} />
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
