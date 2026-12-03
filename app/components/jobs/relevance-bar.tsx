import { cn } from "@/lib/utils";

export function RelevanceBar({ score }: { score: number }) {
  // Job.relevanceScore is already 0-100 (see lib/job-relevance.ts's scoreJobRelevance,
  // which explicitly clamps to that range) -- multiplying by 100 here was treating it
  // as a 0-1 fraction instead, so every nonzero score overflowed past 100 and got
  // clamped to a flat "100%", while a genuine 0 showed "0%". Found live: every job
  // in a real search showed either exactly 100% or exactly 0%, nothing in between.
  const pct = Math.max(0, Math.min(100, Math.round(score)));
  const tone =
    pct >= 75
      ? "bg-gradient-to-r from-teal-400 to-emerald-500"
      : pct >= 50
        ? "bg-gradient-to-r from-amber-400 to-orange-500"
        : "bg-gradient-to-r from-zinc-300 to-zinc-400 dark:from-zinc-600 dark:to-zinc-500";
  const textTone =
    pct >= 75
      ? "text-emerald-700 dark:text-emerald-400"
      : pct >= 50
        ? "text-amber-700 dark:text-amber-400"
        : "text-muted-foreground";
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-16 overflow-hidden rounded-full bg-muted ring-1 ring-inset ring-border/50">
        <div className={cn("h-full rounded-full transition-all", tone)} style={{ width: `${pct}%` }} />
      </div>
      <span className={cn("text-xs font-medium tabular-nums", textTone)}>{pct}%</span>
    </div>
  );
}
