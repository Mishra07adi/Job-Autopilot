import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PortalStatusBadge } from "@/components/shared/status-badge";
import { cn } from "@/lib/utils";
import type { PortalSession } from "@/components/shared/types";
import { DAILY_APPLY_CAP } from "@/components/shared/types";

export function QuotaCard({ session, platformLabel }: { session: PortalSession | null; platformLabel: string }) {
  const used = session?.appliesToday ?? 0;
  const cap = DAILY_APPLY_CAP;
  const pct = Math.min(100, Math.round((used / cap) * 100));
  const tone =
    pct >= 90
      ? "bg-gradient-to-r from-rose-400 to-red-500"
      : pct >= 60
        ? "bg-gradient-to-r from-amber-400 to-orange-500"
        : "bg-gradient-to-r from-teal-400 to-emerald-500";

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm">{platformLabel} quota</CardTitle>
        {session ? <PortalStatusBadge status={session.status} /> : null}
      </CardHeader>
      <CardContent>
        <div className="flex items-baseline justify-between">
          <p className="font-heading text-xl font-semibold">
            {used} <span className="text-sm font-normal text-muted-foreground">/ {cap} today</span>
          </p>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted ring-1 ring-inset ring-border/50">
          <div className={cn("h-full rounded-full transition-all", tone)} style={{ width: `${pct}%` }} />
        </div>
      </CardContent>
    </Card>
  );
}
