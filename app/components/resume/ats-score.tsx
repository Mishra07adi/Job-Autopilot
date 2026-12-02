import { cn } from "@/lib/utils";

export function AtsScore({ score }: { score: number | null }) {
  const value = score ?? 0;
  const tone =
    value >= 80
      ? { ring: "stroke-emerald-500", text: "text-emerald-600 dark:text-emerald-400", label: "Strong" }
      : value >= 60
        ? { ring: "stroke-amber-500", text: "text-amber-600 dark:text-amber-400", label: "Needs work" }
        : { ring: "stroke-red-500", text: "text-red-600 dark:text-red-400", label: "Weak" };

  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (value / 100) * circumference;

  return (
    <div className="flex items-center gap-4">
      <div className="relative size-20 shrink-0">
        <svg viewBox="0 0 80 80" className="size-20 -rotate-90">
          <circle cx="40" cy="40" r={radius} fill="none" strokeWidth="8" className="stroke-muted" />
          {score !== null && (
            <circle
              cx="40"
              cy="40"
              r={radius}
              fill="none"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              className={cn("transition-all duration-500", tone.ring)}
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-heading text-lg font-semibold">{score ?? "—"}</span>
        </div>
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">ATS score</p>
        <p className={cn("text-sm font-semibold", tone.text)}>{score === null ? "Not scored yet" : tone.label}</p>
      </div>
    </div>
  );
}
