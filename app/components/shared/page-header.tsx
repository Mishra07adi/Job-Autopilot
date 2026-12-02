import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="relative pl-4">
        {/* gradient rail anchors the page title with brand color */}
        <span
          aria-hidden
          className="absolute inset-y-0.5 left-0 w-1 rounded-full bg-brand-gradient"
        />
        <h2 className="font-heading text-2xl font-semibold tracking-tight text-foreground">{title}</h2>
        {description ? <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
