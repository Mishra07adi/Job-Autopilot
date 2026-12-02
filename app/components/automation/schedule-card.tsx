import { ClockIcon, InfinityIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

export function ScheduleCard() {
  return (
    <Card className="relative overflow-hidden border-0 bg-brand-gradient text-white shadow-brand">
      {/* layered glow + grid so the hero surface has real depth, not a flat fill */}
      <span
        aria-hidden
        className="pointer-events-none absolute -right-10 -top-16 size-48 rounded-full bg-white/15 blur-2xl"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-20 left-10 size-48 rounded-full bg-black/10 blur-2xl"
      />
      <CardContent className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/20 ring-1 ring-white/25">
            <ClockIcon className="size-5" />
          </div>
          <div>
            <p className="text-sm font-medium text-white/80">Daily run</p>
            <p className="font-heading text-xl font-semibold">10:00 AM, every day</p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-xs font-medium">
          <InfinityIcon className="size-3.5" />
          Fully autonomous — no manual confirm gate
        </div>
      </CardContent>
    </Card>
  );
}
