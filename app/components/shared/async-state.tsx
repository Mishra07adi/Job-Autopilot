import { AlertTriangleIcon, InboxIcon, RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import type { ReactNode } from "react";

export function ErrorState({
  title = "Couldn't load this",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Empty className="border border-dashed border-red-200 bg-red-50/40 dark:border-red-500/20 dark:bg-red-500/5">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="bg-red-100 text-red-600 dark:bg-red-500/15 dark:text-red-400">
          <AlertTriangleIcon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{message}</EmptyDescription>
      </EmptyHeader>
      {onRetry ? (
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCwIcon className="size-3.5" />
            Try again
          </Button>
        </EmptyContent>
      ) : null}
    </Empty>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <Empty className="relative overflow-hidden border border-dashed border-border/70 bg-gradient-to-b from-primary/[0.03] to-transparent">
      {/* soft brand glow behind the icon so empty states feel intentional, not barren */}
      <span
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-10 size-40 -translate-x-1/2 rounded-full bg-brand-gradient opacity-[0.07] blur-2xl"
      />
      <EmptyHeader className="relative">
        <EmptyMedia
          variant="icon"
          className="bg-brand-gradient text-white shadow-brand ring-1 ring-white/15 [&_svg]:size-5"
        >
          {icon ?? <InboxIcon />}
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {action ? <EmptyContent className="relative">{action}</EmptyContent> : null}
    </Empty>
  );
}
