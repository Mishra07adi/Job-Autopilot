import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  icon,
  hint,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "good" | "warning" | "error";
}) {
  const toneClass =
    tone === "good"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "warning"
        ? "text-amber-600 dark:text-amber-400"
        : tone === "error"
          ? "text-red-600 dark:text-red-400"
          : "text-foreground";

  const iconBadgeClass =
    tone === "good"
      ? "bg-gradient-to-br from-emerald-400 to-teal-500 text-white shadow-sm"
      : tone === "warning"
        ? "bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-sm"
        : tone === "error"
          ? "bg-gradient-to-br from-rose-400 to-red-500 text-white shadow-sm"
          : "bg-brand-gradient text-white shadow-brand";

  // Faint tone-matched wash in the top-right corner so each card carries its own
  // color identity instead of being four identical white rectangles.
  const washClass =
    tone === "good"
      ? "from-emerald-500/10"
      : tone === "warning"
        ? "from-amber-500/10"
        : tone === "error"
          ? "from-rose-500/10"
          : "from-primary/10";

  return (
    <Card className="relative transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg">
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 bg-gradient-to-bl to-transparent opacity-70",
          washClass
        )}
      />
      <CardHeader className="relative flex flex-row items-center justify-between space-y-0 pb-0">
        <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
          {label}
        </CardTitle>
        {icon ? (
          <div className={cn("flex size-9 items-center justify-center rounded-xl", iconBadgeClass)}>
            {icon}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="relative">
        <div className={cn("font-heading text-2xl font-semibold", toneClass)}>{value}</div>
        {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      </CardContent>
    </Card>
  );
}

export function StatCardSkeleton() {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-0">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="size-4 rounded" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-7 w-16" />
        <Skeleton className="mt-2 h-3 w-28" />
      </CardContent>
    </Card>
  );
}
