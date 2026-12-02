import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import type {
  ApplicationStatus,
  ColdEmailStatus,
  JobStatus,
  AutomationTaskStatus,
  PortalStatus,
  ResumeStatus,
} from "@/components/shared/types";

export type StatusTone = "good" | "warning" | "error" | "idle" | "info";

export const TONE_DOT: Record<StatusTone, string> = {
  good: "bg-emerald-500",
  warning: "bg-amber-500",
  error: "bg-red-500",
  idle: "bg-zinc-400",
  info: "bg-sky-500",
};

const TONE_CLASS: Record<StatusTone, string> = {
  good: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20",
  warning:
    "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20",
  error:
    "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20",
  idle: "bg-zinc-100 text-zinc-600 ring-1 ring-inset ring-zinc-200 dark:bg-zinc-500/10 dark:text-zinc-400 dark:ring-zinc-500/20",
  info: "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-500/20",
};

function toneBadge(label: string, tone: StatusTone, className?: string) {
  return (
    <Badge
      variant="outline"
      className={cn("border-0 font-medium capitalize", TONE_CLASS[tone], className)}
    >
      {label}
    </Badge>
  );
}

const JOB_STATUS_TONE: Record<JobStatus, StatusTone> = {
  matched: "info",
  applied: "good",
  skipped: "idle",
  failed: "error",
};

export function JobStatusBadge({ status }: { status: JobStatus }) {
  return toneBadge(status.replace("_", " "), JOB_STATUS_TONE[status] ?? "idle");
}

const APPLICATION_STATUS_TONE: Record<ApplicationStatus, StatusTone> = {
  ready_to_submit: "info",
  applied: "good",
  applied_unverified: "warning",
  needs_input: "warning",
  skipped_external: "idle",
  needs_login: "warning",
  failed: "error",
};

export function ApplicationStatusBadge({ status }: { status: ApplicationStatus }) {
  return toneBadge(
    status.replace(/_/g, " "),
    APPLICATION_STATUS_TONE[status] ?? "idle"
  );
}

const COLD_EMAIL_STATUS_TONE: Record<ColdEmailStatus, StatusTone> = {
  draft: "idle",
  sent: "good",
  failed: "error",
};

export function ColdEmailStatusBadge({ status }: { status: ColdEmailStatus }) {
  return toneBadge(status, COLD_EMAIL_STATUS_TONE[status] ?? "idle");
}

const AUTOMATION_TASK_STATUS_TONE: Record<AutomationTaskStatus, StatusTone> = {
  pending: "idle",
  running: "info",
  done: "good",
  failed: "error",
  skipped: "idle",
};

export function AutomationTaskStatusBadge({ status }: { status: AutomationTaskStatus }) {
  return toneBadge(status, AUTOMATION_TASK_STATUS_TONE[status] ?? "idle");
}

const PORTAL_STATUS_TONE: Record<PortalStatus, StatusTone> = {
  connected: "good",
  needs_login: "warning",
  paused: "warning",
  disconnected: "idle",
};

export function PortalStatusBadge({ status }: { status: PortalStatus }) {
  const label = status === "needs_login" ? "needs login" : status;
  return toneBadge(label, PORTAL_STATUS_TONE[status] ?? "idle");
}

const RESUME_STATUS_TONE: Record<ResumeStatus, StatusTone> = {
  uploaded: "idle",
  analyzed: "info",
  tailored: "good",
};

export function ResumeStatusBadge({ status }: { status: ResumeStatus }) {
  return toneBadge(status, RESUME_STATUS_TONE[status] ?? "idle");
}

const SOURCE_LABEL: Record<string, string> = {
  remoteok: "RemoteOK",
  google_jobs: "Google Jobs",
  linkedin_jobs: "LinkedIn Jobs",
  linkedin_post: "LinkedIn Post",
  naukri: "Naukri",
};

const SOURCE_TONE: Record<string, StatusTone> = {
  remoteok: "info",
  google_jobs: "info",
  linkedin_jobs: "idle",
  linkedin_post: "idle",
  naukri: "idle",
};

export function SourceBadge({ source }: { source: string }) {
  return toneBadge(SOURCE_LABEL[source] ?? source, SOURCE_TONE[source] ?? "idle", "normal-case");
}
