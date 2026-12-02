import { CheckCircle2Icon, CircleDashedIcon, XCircleIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AutomationRun } from "@/components/shared/types";

function StepIcon({ status }: { status: AutomationRun["status"] }) {
  if (status === "done") return <CheckCircle2Icon className="size-4 text-emerald-500" />;
  if (status === "failed") return <XCircleIcon className="size-4 text-red-500" />;
  return <CircleDashedIcon className="size-4 animate-pulse text-sky-500" />;
}

function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs)) return "";
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function ActivityFeed({ runs }: { runs: AutomationRun[] }) {
  return (
    <ol className="flex flex-col gap-0.5">
      {runs.map((run, idx) => (
        <li key={run.id} className="relative flex gap-3 pb-4 pl-1 last:pb-0">
          {idx !== runs.length - 1 ? (
            <span className="absolute top-5 left-[11px] h-full w-px bg-border" aria-hidden />
          ) : null}
          <span className="relative z-10 mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-background">
            <StepIcon status={run.status} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-sm font-medium text-foreground">{run.step}</p>
              <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(run.createdAt)}</span>
            </div>
            {run.details ? (
              <p
                className={cn(
                  "truncate text-xs text-muted-foreground",
                  run.status === "failed" && "text-red-500"
                )}
              >
                {run.details}
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
