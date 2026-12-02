// lib/job-search.ts
// Orchestrates "safe tier" job discovery: RemoteOK + Google Jobs, dedup against
// existing Job rows for this resume (by company+title), scores relevance via
// Ollama, and persists matches as Job rows with source "remoteok" | "google_jobs".
//
// Called synchronously by POST /api/jobs/search. Also documented so a worker/
// background runner could call it when processing an AutomationTask of type
// "search_safe" (see ARCHITECTURE.md module 2) — see runSafeJobSearch's doc comment.

import { prisma } from "./db";
import { fetchGoogleJobs } from "./google-jobs";
import { formatResumePlainText } from "./resume-format";
import { dedupKey, fetchRemoteOkJobs } from "./remoteok";
import { scoreJobRelevance } from "./job-relevance";
import { normalizeParsedResume } from "./resume-types";

export interface SafeSearchOptions {
  resumeId: number;
  /** Free-text query used for the Google Jobs search (e.g. candidate's top skill/title). */
  query?: string;
  /** Max RemoteOK listings to consider. */
  remoteOkLimit?: number;
  /** Max Google Jobs listings to consider. */
  googleJobsLimit?: number;
  /** Skip jobs scoring below this relevance threshold (not saved at all). */
  minRelevanceScore?: number;
}

export interface SafeSearchResult {
  created: number;
  skippedDuplicates: number;
  skippedLowRelevance: number;
  errors: string[];
}

/**
 * Runs the full safe-tier discovery pipeline for one resume:
 * 1. Fetch RemoteOK + Google Jobs listings.
 * 2. Dedup against existing Job rows for this resumeId by company+title.
 * 3. Score relevance against the resume via Ollama.
 * 4. Persist matches above minRelevanceScore as Job rows.
 *
 * This function is safe to call from a request handler (it's what
 * POST /api/jobs/search does) OR from a background worker processing an
 * AutomationTask row of type "search_safe" — same function, same contract.
 */
export async function runSafeJobSearch(opts: SafeSearchOptions): Promise<SafeSearchResult> {
  const resume = await prisma.resume.findUnique({ where: { id: opts.resumeId } });
  if (!resume) {
    throw new Error(`Resume ${opts.resumeId} not found.`);
  }
  const parsedData = normalizeParsedResume(JSON.parse(resume.parsedData));
  const resumePlainText = formatResumePlainText(parsedData);

  const query =
    opts.query ??
    (parsedData.skills.slice(0, 3).join(" ") || parsedData.experience[0]?.title || "software engineer");

  const existingJobs = await prisma.job.findMany({
    where: { resumeId: opts.resumeId },
    select: { company: true, title: true },
  });
  const existingKeys = new Set(existingJobs.map((j) => dedupKey(j.company, j.title)));

  const errors: string[] = [];
  let created = 0;
  let skippedDuplicates = 0;
  let skippedLowRelevance = 0;
  const minScore = opts.minRelevanceScore ?? 0;

  type Candidate = {
    title: string;
    company: string;
    location: string;
    url: string;
    description: string;
    source: "remoteok" | "google_jobs";
  };
  const candidates: Candidate[] = [];

  try {
    const remoteOkJobs = await fetchRemoteOkJobs(opts.remoteOkLimit ?? 50);
    for (const j of remoteOkJobs) {
      candidates.push({
        title: j.title,
        company: j.company,
        location: j.location,
        url: j.url,
        description: j.description,
        source: "remoteok",
      });
    }
  } catch (err) {
    errors.push(`RemoteOK: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const googleJobs = await fetchGoogleJobs(query, opts.googleJobsLimit ?? 15);
    for (const j of googleJobs) {
      candidates.push({
        title: j.title,
        company: j.company,
        location: j.location,
        url: j.url,
        description: j.description,
        source: "google_jobs",
      });
    }
  } catch (err) {
    errors.push(`Google Jobs: ${err instanceof Error ? err.message : String(err)}`);
  }

  const seenThisRun = new Set(existingKeys);
  for (const candidate of candidates) {
    const key = dedupKey(candidate.company, candidate.title);
    if (seenThisRun.has(key)) {
      skippedDuplicates++;
      continue;
    }
    seenThisRun.add(key);

    const relevance = await scoreJobRelevance(resumePlainText, {
      title: candidate.title,
      company: candidate.company,
      description: candidate.description,
    });

    if (relevance.score < minScore) {
      skippedLowRelevance++;
      continue;
    }

    await prisma.job.create({
      data: {
        resumeId: opts.resumeId,
        title: candidate.title,
        company: candidate.company,
        location: candidate.location || null,
        url: candidate.url,
        description: candidate.description,
        source: candidate.source,
        relevanceScore: relevance.score,
        status: "matched",
      },
    });
    created++;
  }

  return { created, skippedDuplicates, skippedLowRelevance, errors };
}
