// Client-side mirrors of the Prisma schema shapes (see prisma/schema.prisma), as the
// JSON shapes we expect API routes to return. Dates arrive as ISO strings over JSON.

export type ResumeStatus = "uploaded" | "analyzed" | "tailored";

export interface Resume {
  id: number;
  fileName: string;
  filePath: string;
  rawText: string;
  parsedData: string; // JSON string
  aiSuggestions: string; // JSON string
  tailoredText: string | null;
  atsScore: number | null;
  status: ResumeStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ParsedResumeData {
  fullName?: string;
  email?: string;
  phone?: string;
  location?: string;
  summary?: string;
  skills?: string[];
  experience?: Array<{
    title?: string;
    company?: string;
    duration?: string;
    bullets?: string[];
  }>;
  education?: Array<{
    degree?: string;
    school?: string;
    year?: string;
  }>;
}

export type SuggestionPriority = "high" | "medium" | "low";

export interface AiSuggestion {
  id?: string;
  priority: SuggestionPriority;
  category?: string;
  title: string;
  detail: string;
  accepted?: boolean;
}

export type JobSource =
  | "remoteok"
  | "google_jobs"
  | "linkedin_jobs"
  | "linkedin_post"
  | "naukri";

export type JobApplyType = "easy_apply" | "quick_apply" | "external";
export type JobStatus = "matched" | "applied" | "skipped" | "failed";

export interface Job {
  id: number;
  resumeId: number;
  title: string;
  company: string;
  location: string | null;
  url: string;
  description: string;
  source: JobSource;
  applyType: JobApplyType | null;
  relevanceScore: number;
  status: JobStatus;
  createdAt: string;
}

export interface HRContact {
  id: number;
  jobId: number;
  name: string | null;
  email: string;
  linkedinUrl: string | null;
  role: string | null;
  source: "linkedin_post" | "company_page" | "mx_pattern";
  confidence: number;
  createdAt: string;
  job?: Pick<Job, "id" | "title" | "company">;
}

export type ColdEmailStatus = "draft" | "sent" | "failed";

export interface ColdEmail {
  id: number;
  jobId: number;
  contactId: number | null;
  subject: string;
  body: string;
  status: ColdEmailStatus;
  sentAt: string | null;
  createdAt: string;
  job?: Pick<Job, "id" | "title" | "company">;
  contact?: Pick<HRContact, "id" | "name" | "email"> | null;
}

export type ApplicationPlatform = "linkedin" | "naukri";
export type ApplicationStatus =
  | "ready_to_submit"
  | "applied"
  // A submit action was taken but no success confirmation could be detected
  // afterward (see worker/src/naukri.ts's verifyApplySuccess) -- distinct from
  // "applied" (confirmed) so the audit trail doesn't overstate certainty.
  | "applied_unverified"
  | "needs_input"
  | "skipped_external"
  | "needs_login"
  | "failed";

export interface ApplicationAttempt {
  id: number;
  jobId: number;
  platform: ApplicationPlatform;
  applyType: string | null;
  status: ApplicationStatus;
  answersJson: string | null;
  errorReason: string | null;
  appliedAt: string | null;
  createdAt: string;
  job?: Pick<Job, "id" | "title" | "company" | "url">;
}

export type PortalPlatform = "linkedin" | "naukri";
export type PortalStatus = "connected" | "needs_login" | "paused" | "disconnected";

export interface PortalSession {
  id: number;
  platform: PortalPlatform;
  status: PortalStatus;
  accountLabel: string | null;
  profileDir: string;
  lastVerifiedAt: string | null;
  cooldownUntil: string | null;
  cooldownReason: string | null;
  appliesToday: number;
  appliesDate: string | null;
  updatedAt: string;
}

export type AutomationTaskType =
  | "search_safe"
  | "search_linkedin"
  | "search_naukri"
  | "scan_linkedin_posts"
  | "send_email"
  | "apply";

export type AutomationTaskStatus = "pending" | "running" | "done" | "failed" | "skipped";

export interface AutomationTask {
  id: number;
  type: AutomationTaskType;
  platform: PortalPlatform | null;
  resumeId: number | null;
  jobId: number | null;
  payloadJson: string;
  status: AutomationTaskStatus;
  attempts: number;
  resultJson: string | null;
  scheduledFor: string;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRun {
  id: number;
  taskId: number | null;
  step: string;
  status: "running" | "done" | "failed";
  details: string | null;
  createdAt: string;
}

export interface HealthPortal {
  platform: PortalPlatform;
  status: PortalStatus;
  cooldownUntil: string | null;
  cooldownReason: string | null;
  accountLabel?: string | null;
  lastVerifiedAt?: string | null;
}

// Matches the real GET /api/health response (app/app/api/health/route.ts) —
// ollama/smtp are objects with a boolean `ok`, not bare "ok"/"error" strings, and
// portal status comes back as a flat `portals` array (one entry per platform), not
// as separate `linkedin`/`naukri` keys. A prior version of this type assumed the
// latter shape, which never matched the server and left the top-bar health pills
// silently stuck on "unknown" for every field (no crash, just wrong status).
export interface HealthStatus {
  ollama: { ok: boolean; detail?: string };
  smtp: { ok: boolean; detail?: string };
  portals: HealthPortal[];
}

export const DAILY_APPLY_CAP = 20; // display-only fallback if the API doesn't expose a configured max
