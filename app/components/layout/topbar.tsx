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
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur supports-backdrop-filter:bg-background/60">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-1 h-5" />
      <h1 className="font-heading text-sm font-semibold text-foreground">{title}</h1>
      <div className="ml-auto flex items-center gap-2">
        <HealthPills />
      </div>
    </header>
  );
}
