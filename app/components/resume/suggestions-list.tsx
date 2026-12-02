"use client";

import { AlertCircleIcon, CheckCircle2Icon, CheckIcon, InfoIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AiSuggestion, SuggestionPriority } from "@/components/shared/types";

const PRIORITY_META: Record<
  SuggestionPriority,
  { label: string; icon: typeof AlertCircleIcon; badgeClass: string }
> = {
  high: {
    label: "High priority",
    icon: AlertCircleIcon,
    badgeClass:
      "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20",
  },
  medium: {
    label: "Medium priority",
    icon: InfoIcon,
    badgeClass:
      "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20",
  },
  low: {
    label: "Low priority",
    icon: InfoIcon,
    badgeClass:
      "bg-zinc-100 text-zinc-600 ring-1 ring-inset ring-zinc-200 dark:bg-zinc-500/10 dark:text-zinc-400 dark:ring-zinc-500/20",
  },
};

const ORDER: SuggestionPriority[] = ["high", "medium", "low"];

export function SuggestionsList({
  suggestions,
  onAccept,
  acceptingId,
}: {
  suggestions: AiSuggestion[];
  onAccept?: (suggestion: AiSuggestion) => void;
  acceptingId?: string | null;
}) {
  return (
    <div className="flex flex-col gap-6">
      {ORDER.map((priority) => {
        const group = suggestions.filter((s) => s.priority === priority);
        if (group.length === 0) return null;
        const meta = PRIORITY_META[priority];
        return (
          <div key={priority}>
            <div className="mb-2 flex items-center gap-2">
              <meta.icon className="size-3.5" />
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                {meta.label}
              </p>
              <Badge variant="outline" className={cn("border-0", meta.badgeClass)}>
                {group.length}
              </Badge>
            </div>
            <div className="flex flex-col gap-2">
              {group.map((s, i) => {
                const id = s.id ?? `${priority}-${i}`;
                return (
                  <Card key={id} className={cn(s.accepted && "border-emerald-200 bg-emerald-50/40 dark:border-emerald-500/20 dark:bg-emerald-500/5")}>
                    <CardContent className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium">{s.title}</p>
                          {s.category ? (
                            <Badge variant="outline" className="text-[10px] font-normal">
                              {s.category}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">{s.detail}</p>
                      </div>
                      {onAccept ? (
                        <Button
                          size="sm"
                          variant={s.accepted ? "secondary" : "outline"}
                          disabled={s.accepted || acceptingId === id}
                          onClick={() => onAccept(s)}
                          className="shrink-0"
                        >
                          {s.accepted ? (
                            <>
                              <CheckCircle2Icon className="size-3.5 text-emerald-600" />
                              Applied
                            </>
                          ) : (
                            <>
                              <CheckIcon className="size-3.5" />
                              {acceptingId === id ? "Applying…" : "Accept"}
                            </>
                          )}
                        </Button>
                      ) : null}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
