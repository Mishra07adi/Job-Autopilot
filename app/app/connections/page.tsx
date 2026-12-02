"use client";

import { useCallback } from "react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState } from "@/components/shared/async-state";
import { PortalCard } from "@/components/connections/portal-card";
import { apiGet, apiMutate } from "@/components/shared/api";
import { useAsyncData } from "@/components/shared/use-async-data";
import type { PortalPlatform, PortalSession } from "@/components/shared/types";

interface ConnectionsData {
  linkedin: PortalSession | null;
  naukri: PortalSession | null;
}

async function fetchSessions(): Promise<ConnectionsData> {
  const result = await apiGet<PortalSession[] | { sessions: PortalSession[] }>("/api/connections");
  if (!result.ok) throw new Error(result.error);
  const sessions = Array.isArray(result.data) ? result.data : result.data.sessions ?? [];
  return {
    linkedin: sessions.find((s) => s.platform === "linkedin") ?? null,
    naukri: sessions.find((s) => s.platform === "naukri") ?? null,
  };
}

export default function ConnectionsPage() {
  const { state, refresh } = useAsyncData(fetchSessions);

  const handleLogin = useCallback(
    async (platform: PortalPlatform) => {
      const result = await apiMutate("/api/mcp", "POST", { platform, action: "open_login" });
      if (result.ok) {
        toast.success(`Opening a login window for ${platform} — complete it there, then come back and verify.`);
      } else {
        toast.error(result.error);
      }
      refresh();
    },
    [refresh]
  );

  const handleVerify = useCallback(
    async (platform: PortalPlatform) => {
      const result = await apiMutate("/api/mcp", "POST", { platform, action: "verify" });
      if (result.ok) {
        toast.success(`${platform} session verified.`);
      } else {
        toast.error(result.error);
      }
      refresh();
    },
    [refresh]
  );

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PageHeader
        title="Connections"
        description="LinkedIn and Naukri sessions the worker uses for scanning and applying. Login happens once, headful, in a real browser window owned by the worker process."
      />

      {state.status === "loading" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}

      {state.status === "error" && <ErrorState message={state.error} onRetry={refresh} />}

      {state.status === "ready" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <PortalCard platform="linkedin" session={state.data.linkedin} onLogin={handleLogin} onVerify={handleVerify} />
          <PortalCard platform="naukri" session={state.data.naukri} onLogin={handleLogin} onVerify={handleVerify} />
        </div>
      )}

      <Card>
        <CardContent className="text-sm text-muted-foreground">
          <p className="font-medium text-foreground">How the circuit breaker works</p>
          <p className="mt-1">
            Before any LinkedIn/Naukri action, the worker checks{" "}
            <code className="rounded bg-muted px-1 py-0.5 text-xs">cooldownUntil</code>. If a WAF
            block, CAPTCHA, or challenge is detected during a run, that platform is paused for
            24–48h automatically — no human decision needed. If it&apos;s a genuine 2FA/CAPTCHA
            challenge rather than a timed rate-limit, you&apos;ll need to re-login manually using
            the button above once the cooldown clears.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
