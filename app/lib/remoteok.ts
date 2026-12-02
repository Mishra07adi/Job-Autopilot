// lib/remoteok.ts
// Fetches RemoteOK's public JSON API. No auth needed, but RemoteOK requires a
// descriptive User-Agent or it may reject/throttle requests.

export interface RemoteOkJob {
  id: string;
  title: string;
  company: string;
  location: string;
  url: string;
  description: string;
  tags: string[];
}

interface RawRemoteOkEntry {
  id?: string | number;
  position?: string;
  company?: string;
  location?: string;
  url?: string;
  description?: string;
  tags?: string[];
  legal?: unknown; // first array element is a legal notice, not a job
}

const REMOTEOK_URL = "https://remoteok.com/api";
const USER_AGENT =
  process.env.REMOTEOK_USER_AGENT ??
  "JobAutoPilot/1.0 (personal project; contact: " + (process.env.CONTACT_EMAIL ?? "unknown@example.com") + ")";

/** Strips basic HTML tags from RemoteOK's description field (it returns HTML). */
function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export class RemoteOkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RemoteOkError";
  }
}

/** Fetches and normalizes RemoteOK's live job listing feed. */
export async function fetchRemoteOkJobs(limit = 50): Promise<RemoteOkJob[]> {
  let res: Response;
  try {
    res = await fetch(REMOTEOK_URL, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new RemoteOkError(
      `Could not reach RemoteOK: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  if (!res.ok) {
    throw new RemoteOkError(`RemoteOK returned HTTP ${res.status}`);
  }

  const raw = (await res.json()) as RawRemoteOkEntry[];
  if (!Array.isArray(raw)) throw new RemoteOkError("Unexpected RemoteOK response shape.");

  const jobs: RemoteOkJob[] = [];
  for (const entry of raw) {
    // The first element of RemoteOK's array is always a legal/metadata notice, not a job.
    if (entry.legal || !entry.position || !entry.company) continue;
    jobs.push({
      id: String(entry.id ?? entry.url ?? `${entry.company}-${entry.position}`),
      title: entry.position,
      company: entry.company,
      location: entry.location ?? "Remote",
      url: entry.url ?? "https://remoteok.com",
      description: stripHtml(entry.description ?? ""),
      tags: Array.isArray(entry.tags) ? entry.tags : [],
    });
    if (jobs.length >= limit) break;
  }
  return jobs;
}

/** Normalizes a company+title pair for dedup comparisons (case/space insensitive). */
export function dedupKey(company: string, title: string): string {
  return `${company.trim().toLowerCase()}::${title.trim().toLowerCase()}`;
}

/** Removes jobs whose (company,title) dedup key is already present in `existingKeys`. */
export function dedupeJobs<T extends { company: string; title: string }>(
  jobs: T[],
  existingKeys: Set<string>
): T[] {
  const seen = new Set(existingKeys);
  const out: T[] = [];
  for (const job of jobs) {
    const key = dedupKey(job.company, job.title);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(job);
  }
  return out;
}
