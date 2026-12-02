"use client";

import { useState } from "react";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  Loader2Icon,
  LogInIcon,
  PauseCircleIcon,
  PowerOffIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { PortalPlatform, PortalSession } from "@/components/shared/types";

function formatCooldownUntil(iso: string | null): string {
  if (!iso) return "unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unknown";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const PLATFORM_LABEL: Record<PortalPlatform, string> = {
  linkedin: "LinkedIn",
  naukri: "Naukri",
};

export function PortalCard({
  platform,
  session,
  onLogin,
  onVerify,
}: {
  platform: PortalPlatform;
  session: PortalSession | null;
  onLogin: (platform: PortalPlatform) => Promise<void>;
  onVerify: (platform: PortalPlatform) => Promise<void>;
}) {
  const [loggingIn, setLoggingIn] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const status = session?.status ?? "disconnected";

  const visuals = {
    connected: {
      wrapClass: "border-emerald-200 bg-emerald-50/30 dark:border-emerald-500/20 dark:bg-emerald-500/5",
      icon: <CheckCircle2Icon className="size-5 text-emerald-600 dark:text-emerald-400" />,
      headline: "Connected",
      headlineClass: "text-emerald-700 dark:text-emerald-400",
    },
    needs_login: {
      wrapClass: "border-amber-200 bg-amber-50/30 dark:border-amber-500/20 dark:bg-amber-500/5",
      icon: <AlertTriangleIcon className="size-5 text-amber-600 dark:text-amber-400" />,
      headline: "Needs login",
      headlineClass: "text-amber-700 dark:text-amber-400",
    },
    paused: {
      wrapClass: "border-amber-300 bg-amber-50/50 dark:border-amber-500/30 dark:bg-amber-500/10",
      icon: <PauseCircleIcon className="size-5 text-amber-600 dark:text-amber-400" />,
      headline: "Paused — cooldown",
      headlineClass: "text-amber-700 dark:text-amber-400",
    },
    disconnected: {
      wrapClass: "border-border",
      icon: <PowerOffIcon className="size-5 text-muted-foreground" />,
      headline: "Disconnected",
      headlineClass: "text-muted-foreground",
    },
  }[status];

  return (
    <Card className={cn("transition-colors", visuals.wrapClass)}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="text-base">{PLATFORM_LABEL[platform]}</CardTitle>
          <CardDescription>
            {session?.accountLabel ?? "No account linked yet"}
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          {visuals.icon}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className={cn("text-sm font-semibold", visuals.headlineClass)}>{visuals.headline}</p>

        {status === "paused" && (
          <div className="rounded-lg bg-amber-100/60 p-3 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            <p className="font-medium">
              Cooldown until {formatCooldownUntil(session?.cooldownUntil ?? null)}
            </p>
            <p className="mt-0.5 text-amber-700/90 dark:text-amber-400/80">
              Reason: {session?.cooldownReason ?? "unspecified"}. The circuit breaker paused this
              platform automatically — no action needed until the cooldown lifts, unless it&apos;s
              a 2FA/CAPTCHA challenge (then re-login will be required).
            </p>
          </div>
        )}

        {status === "needs_login" && (
          <p className="text-xs text-muted-foreground">
            Session expired or was never established. Open the login flow to re-authenticate in a
            real headful browser window.
          </p>
        )}

        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>Applies today</span>
          <span className="text-right font-medium text-foreground">{session?.appliesToday ?? 0}</span>
          <span>Last verified</span>
          <span className="text-right font-medium text-foreground">
            {session?.lastVerifiedAt ? new Date(session.lastVerifiedAt).toLocaleString() : "never"}
          </span>
        </div>

        <div className="flex gap-2 pt-1">
          <Button
            size="sm"
            variant="outline"
            disabled={loggingIn}
            onClick={async () => {
              setLoggingIn(true);
              await onLogin(platform);
              setLoggingIn(false);
            }}
          >
            {loggingIn ? <Loader2Icon className="size-3.5 animate-spin" /> : <LogInIcon className="size-3.5" />}
            {status === "connected" ? "Re-login" : "Open login"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={verifying}
            onClick={async () => {
              setVerifying(true);
              await onVerify(platform);
              setVerifying(false);
            }}
          >
            {verifying ? <Loader2Icon className="size-3.5 animate-spin" /> : <ShieldCheckIcon className="size-3.5" />}
            Verify session
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
