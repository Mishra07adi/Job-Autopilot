"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLinkIcon, SendIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, EmptyState } from "@/components/shared/async-state";
import { ApplicationStatusBadge } from "@/components/shared/status-badge";
import { QuotaCard } from "@/components/applications/quota-card";
import { apiGet } from "@/components/shared/api";
import { useAsyncData } from "@/components/shared/use-async-data";
import type { ApplicationAttempt, ApplicationStatus, PortalSession } from "@/components/shared/types";

interface ApplicationsData {
  applications: ApplicationAttempt[];
  linkedin: PortalSession | null;
  naukri: PortalSession | null;
}

async function fetchData(): Promise<ApplicationsData> {
  const [appsRes, sessionsRes] = await Promise.all([
    apiGet<ApplicationAttempt[] | { applications: ApplicationAttempt[] }>("/api/applications"),
    apiGet<PortalSession[] | { sessions: PortalSession[] }>("/api/connections"),
  ]);

  if (!appsRes.ok) throw new Error(appsRes.error);

  const applications = Array.isArray(appsRes.data) ? appsRes.data : appsRes.data.applications ?? [];
  const sessions = sessionsRes.ok
    ? Array.isArray(sessionsRes.data)
      ? sessionsRes.data
      : sessionsRes.data.sessions ?? []
    : [];

  return {
    applications,
    linkedin: sessions.find((s) => s.platform === "linkedin") ?? null,
    naukri: sessions.find((s) => s.platform === "naukri") ?? null,
  };
}

const STATUS_FILTERS: Array<ApplicationStatus | "all"> = [
  "all",
  "ready_to_submit",
  "applied",
  "needs_input",
  "needs_login",
  "skipped_external",
  "failed",
];

export default function ApplicationsPage() {
  const { state, refresh } = useAsyncData(fetchData);
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const applications = useMemo(() => (state.status === "ready" ? state.data.applications : []), [state]);
  const filtered = useMemo(() => {
    const list = statusFilter === "all" ? applications : applications.filter((a) => a.status === statusFilter);
    return [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [applications, statusFilter]);

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader
        title="Applications"
        description="Every Easy Apply / Quick Apply attempt the autopilot has made or queued."
      />

      {state.status === "ready" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <QuotaCard session={state.data.linkedin} platformLabel="LinkedIn" />
          <QuotaCard session={state.data.naukri} platformLabel="Naukri" />
        </div>
      )}

      <div className="flex items-center gap-2">
        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v ?? "all")}>
          <SelectTrigger className="w-48">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((s) => (
              <SelectItem key={s} value={s}>
                {s === "all" ? "All statuses" : s.replace(/_/g, " ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">
          {filtered.length} of {applications.length}
        </span>
      </div>

      {state.status === "loading" && (
        <Card>
          <div className="flex flex-col gap-3 p-4">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        </Card>
      )}

      {state.status === "error" && <ErrorState message={state.error} onRetry={refresh} />}

      {state.status === "ready" && filtered.length === 0 && (
        <EmptyState
          icon={<SendIcon />}
          title={applications.length === 0 ? "No applications yet" : "No applications match this filter"}
          description={
            applications.length === 0
              ? "Once jobs are matched, the autopilot queues applications automatically."
              : "Try a different status filter."
          }
        />
      )}

      {state.status === "ready" && filtered.length > 0 && (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Job</TableHead>
                <TableHead>Platform</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Applied</TableHead>
                <TableHead>Note</TableHead>
                <TableHead className="text-right">Link</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((app) => (
                <TableRow key={app.id}>
                  <TableCell className="whitespace-normal">
                    <p className="font-medium text-foreground">{app.job?.title ?? `Job #${app.jobId}`}</p>
                    <p className="text-xs text-muted-foreground">{app.job?.company}</p>
                  </TableCell>
                  <TableCell className="capitalize">{app.platform}</TableCell>
                  <TableCell>
                    <ApplicationStatusBadge status={app.status} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {app.appliedAt ? new Date(app.appliedAt).toLocaleString() : "—"}
                  </TableCell>
                  <TableCell className="max-w-56 truncate text-xs text-muted-foreground">
                    {app.errorReason ?? "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    {app.job?.url ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        render={<Link href={app.job.url} target="_blank" rel="noreferrer" />}
                        nativeButton={false}
                      >
                        <ExternalLinkIcon className="size-3.5" />
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
