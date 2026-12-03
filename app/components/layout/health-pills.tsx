"use client";

import { useEffect, useState } from "react";
import { CircleIcon } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { apiGet } from "@/components/shared/api";
import { TONE_DOT, type StatusTone } from "@/components/shared/status-badge";
import type { HealthPortal, HealthStatus } from "@/components/shared/types";

const POLL_MS = 30_000;

function formatRelativeFuture(iso: string | null): string | null {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return null;
  const diffMs = target - Date.now();
  if (diffMs <= 0) return "shortly";
  const mins = Math.round(diffMs / 60_000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours}h`;
  const days = Math.round(hours / 24);
  return `${days}d`;
}

function portalPillState(session: HealthPortal | null): {
  tone: StatusTone;
  label: string;
  detail: string;
} {
  if (!session) {
    return { tone: "idle", label: "unknown", detail: "No session record yet." };
  }
  if (session.status === "paused") {
    const until = formatRelativeFuture(session.cooldownUntil);
    return {
      tone: "warning",
      label: until ? `paused · ${until}` : "paused",
      detail: `Paused — cooldown${session.cooldownUntil ? ` until ${new Date(session.cooldownUntil).toLocaleString()}` : ""}${
        session.cooldownReason ? ` (${session.cooldownReason})` : ""
      }`,
    };
  }
  if (session.status === "needs_login") {
    return { tone: "warning", label: "needs login", detail: "Session expired — re-authenticate from Connections." };
  }
  if (session.status === "connected") {
    return {
      tone: "good",
      label: "connected",
      detail: session.accountLabel ? `Connected as ${session.accountLabel}` : "Connected",
    };
  }
  return { tone: "idle", label: "disconnected", detail: "Not connected yet." };
}

function Pill({
  label,
  tone,
  detail,
}: {
  label: string;
  tone: StatusTone;
  detail: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div className="flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs font-medium text-foreground/80 transition-colors hover:bg-muted">
            <CircleIcon className={cn("size-2 rounded-full", TONE_DOT[tone])} fill="currentColor" />
            <span>{label}</span>
          </div>
        }
      />
      <TooltipContent>{detail}</TooltipContent>
    </Tooltip>
  );
}

export function HealthPills() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function poll() {
      const result = await apiGet<HealthStatus>("/api/health");
      if (!mounted) return;
      if (result.ok) {
        setHealth(result.data);
        setFailed(false);
      } else {
        setFailed(true);
      }
    }

    poll();
    const interval = setInterval(poll, POLL_MS);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  if (failed && !health) {
    return (
      <div className="flex items-center gap-2">
        <Pill label="status unknown" tone="idle" detail="Could not reach /api/health." />
      </div>
    );
  }

  // health.ollama/health.smtp are { ok: boolean, detail?: string } objects, and
  // per-platform status comes as a flat `portals` array — not separate
  // `linkedin`/`naukri` keys. See the HealthStatus type's doc comment for why
  // this matters (a prior mismatched assumption here silently stuck every pill
  // on "unknown" without ever throwing).
  const ollamaOk = health?.ollama?.ok;
  const smtpOk = health?.smtp?.ok;
  const ollamaTone: StatusTone = ollamaOk === true ? "good" : ollamaOk === false ? "error" : "idle";
  const smtpTone: StatusTone = smtpOk === true ? "good" : smtpOk === false ? "error" : "idle";
  const linkedin = portalPillState(health?.portals?.find((p) => p.platform === "linkedin") ?? null);
  const naukri = portalPillState(health?.portals?.find((p) => p.platform === "naukri") ?? null);

  return (
    <div className="flex items-center gap-2">
      <Pill
        label="Ollama"
        tone={ollamaTone}
        detail={
          ollamaOk === true
            ? "Local Ollama model reachable."
            : ollamaOk === false
              ? health?.ollama?.detail ?? "Ollama unreachable — resume AI features will degrade."
              : "Ollama status unknown."
        }
      />
      <Pill
        label="SMTP"
        tone={smtpTone}
        detail={
          smtpOk === true
            ? "SMTP/Gmail App Password configured."
            : smtpOk === false
              ? health?.smtp?.detail ?? "SMTP not configured or unreachable — cold emails can't send."
              : "SMTP status unknown."
        }
      />
      <Pill label={`LinkedIn · ${linkedin.label}`} tone={linkedin.tone} detail={linkedin.detail} />
      <Pill label={`Naukri · ${naukri.label}`} tone={naukri.tone} detail={naukri.detail} />
    </div>
  );
}
