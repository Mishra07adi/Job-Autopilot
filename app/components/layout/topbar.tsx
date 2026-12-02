"use client";

import { usePathname } from "next/navigation";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { HealthPills } from "@/components/layout/health-pills";

const TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/resume": "Resume",
  "/jobs": "Jobs",
  "/applications": "Applications",
  "/emails": "Emails",
  "/connections": "Connections",
  "/automation": "Automation",
};

export function Topbar() {
  const pathname = usePathname();
  const title = TITLES[pathname] ?? "Job AutoPilot";

  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b border-border/60 bg-background/70 px-4 backdrop-blur-xl supports-backdrop-filter:bg-background/50">
      {/* thin gradient hairline so the top edge reads as branded, not generic */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-brand-gradient opacity-40"
      />
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-1 h-5" />
      <span aria-hidden className="size-1.5 rounded-full bg-brand-gradient shadow-brand" />
      <h1 className="font-heading text-sm font-semibold text-foreground">{title}</h1>
      <div className="ml-auto flex items-center gap-2">
        <HealthPills />
      </div>
    </header>
  );
}
