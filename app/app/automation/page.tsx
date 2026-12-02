"use client";

import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangleIcon, BotIcon, PlayIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { AutomationTaskStatusBadge } from "@/components/shared/status-badge";
import { ScheduleCard } from "@/components/automation/schedule-card";
import { apiGet, apiMutate } from "@/components/shared/api";
import { useAsyncData } from "@/components/shared/use-async-data";
import type { AutomationTask, AutomationTaskType, PortalSession } from "@/components/shared/types";

interface SessionsData {
  linkedin: PortalSession | null;
  naukri: PortalSession | null;
}

async function fetchTasks(): Promise<AutomationTask[]> {
  const result = await apiGet<AutomationTask[] | { tasks: AutomationTask[] }>("/api/automation/tasks");
  if (!result.ok) throw new Error(result.error);
  return Array.isArray(result.data) ? result.data : result.data.tasks ?? [];
}

// Fetched independently of tasks so a tasks-API outage never hides the paused-platform
// safety banner, which is the more important signal on this page.
async function fetchSessions(): Promise<SessionsData> {
  const result = await apiGet<PortalSession[] | { sessions: PortalSession[] }>("/api/connections");
  if (!result.ok) throw new Error(result.error);
  const sessions = Array.isArray(result.data) ? result.data : result.data.sessions ?? [];
  return {
    linkedin: sessions.find((s) => s.platform === "linkedin") ?? null,
    naukri: sessions.find((s) => s.platform === "naukri") ?? null,
  };
}

const TASK_TYPES: AutomationTaskType[] = [
  "search_safe",
  "search_linkedin",
  "search_naukri",
  "scan_linkedin_posts",
  "send_email",
  "apply",
];

function formatUntil(iso: string | null): string {
  if (!iso) return "unknown";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default function AutomationPage() {
  const { state, refresh } = useAsyncData(fetchTasks);
  const { state: sessionsState } = useAsyncData(fetchSessions);
  const [taskType, setTaskType] = useState<AutomationTaskType>("search_safe");
  const [queuing, setQueuing] = useState(false);

  const handleRunNow = useCallback(async () => {
    setQueuing(true);
    const result = await apiMutate<AutomationTask>("/api/automation/tasks", "POST", { type: taskType });
    if (result.ok) {
      toast.success(`Queued "${taskType}" — the worker polls for pending tasks every ~10s.`);
      refresh();
    } else {
      toast.error(result.error);
    }
    setQueuing(false);
  }, [taskType, refresh]);

  const tasks = useMemo(() => (state.status === "ready" ? state.data : []), [state]);
  const sortedTasks = useMemo(
    () => [...tasks].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [tasks]
  );

  const pausedPlatforms =
    sessionsState.status === "ready"
      ? [sessionsState.data.linkedin, sessionsState.data.naukri].filter(
          (s): s is PortalSession => !!s && s.status === "paused"
        )
      : [];

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader
        title="Automation"
        description="Searching, matching, emailing, and applying all happen on their own — there is no manual approval step in this version."
      />

      <ScheduleCard />

      <Alert>
        <BotIcon />
        <AlertTitle>This system is designed to be fully autonomous</AlertTitle>
        <AlertDescription>
          Per the architecture, cold emails send and job applications submit automatically once
          matched — there is intentionally no human confirm gate this time. The only automatic
          brake is the LinkedIn/Naukri circuit breaker below: if either platform shows a
          CAPTCHA, WAF block, or rate-limit signal, it pauses itself for 24–48h. Everything else
          (resume parsing, safe job discovery, email drafting) keeps running regardless.
        </AlertDescription>
      </Alert>

      {pausedPlatforms.length > 0 && (
        <div className="flex flex-col gap-2">
          {pausedPlatforms.map((s) => (
            <Alert key={s.platform} className="border-amber-300 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/10">
              <AlertTriangleIcon className="text-amber-600 dark:text-amber-400" />
              <AlertTitle className="text-amber-800 dark:text-amber-300">
                <span className="capitalize">{s.platform}</span> is paused — cooldown until{" "}
                {formatUntil(s.cooldownUntil)}
              </AlertTitle>
              <AlertDescription className="text-amber-700/90 dark:text-amber-400/80">
                Reason: {s.cooldownReason ?? "unspecified"}. Apply tasks for this platform will be
                skipped automatically until the cooldown lifts.
              </AlertDescription>
            </Alert>
          ))}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Run a task now</CardTitle>
          <CardDescription>
            Inserts an <code className="rounded bg-muted px-1 py-0.5 text-xs">AutomationTask</code> row the worker will
            pick up on its next poll (~10s).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Select value={taskType} onValueChange={(v) => setTaskType(v as AutomationTaskType)}>
            <SelectTrigger className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TASK_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {t.replace(/_/g, " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button onClick={handleRunNow} disabled={queuing}>
            <PlayIcon className="size-4" />
            {queuing ? "Queuing…" : "Queue task"}
          </Button>
        </CardContent>
      </Card>

      <div>
        <h3 className="mb-3 font-heading text-sm font-semibold text-foreground">Task queue &amp; history</h3>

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

        {state.status === "ready" && sortedTasks.length === 0 && (
          <EmptyState
            icon={<BotIcon />}
            title="No tasks yet"
            description="Queue one above, or wait for the 10 AM daily run."
          />
        )}

        {state.status === "ready" && sortedTasks.length > 0 && (
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Platform</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Attempts</TableHead>
                  <TableHead>Scheduled for</TableHead>
                  <TableHead>Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedTasks.map((task) => (
                  <TableRow key={task.id}>
                    <TableCell className="font-medium capitalize">{task.type.replace(/_/g, " ")}</TableCell>
                    <TableCell className="text-muted-foreground capitalize">{task.platform ?? "—"}</TableCell>
                    <TableCell>
                      <AutomationTaskStatusBadge status={task.status} />
                    </TableCell>
                    <TableCell className="text-muted-foreground">{task.attempts}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(task.scheduledFor).toLocaleString()}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(task.updatedAt).toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </div>
    </div>
  );
}
