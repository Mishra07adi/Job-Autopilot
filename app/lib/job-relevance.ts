// lib/job-relevance.ts
// Scores a candidate's relevance to a job description (0-100) via Ollama,
// given the resume's plain-text content.

import { ollamaGenerateJson } from "./ollama";

const RELEVANCE_SYSTEM_PROMPT = `You score how relevant a job posting is to a candidate's resume.
Output ONLY a single JSON object, no prose, no markdown fences:
{ "score": <integer 0-100>, "reason": "<one short sentence>" }
Score based on skills overlap, seniority match, and domain relevance. 0 = no fit, 100 = excellent fit.`;

export interface RelevanceResult {
  score: number;
  reason: string;
}

/** Scores relevance between a resume's plain text and a job description via Ollama. */
export async function scoreJobRelevance(
  resumePlainText: string,
  job: { title: string; company: string; description: string }
): Promise<RelevanceResult> {
  try {
    const result = await ollamaGenerateJson<{ score?: unknown; reason?: unknown }>({
      system: RELEVANCE_SYSTEM_PROMPT,
      prompt: `Resume:\n${resumePlainText.slice(0, 6000)}\n\nJob Title: ${job.title}\nCompany: ${job.company}\nJob Description:\n${job.description.slice(0, 3000)}\n\nScore the relevance.`,
      temperature: 0.1,
    });
    const n = typeof result.score === "number" ? result.score : Number(result.score);
    const score = Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
    return { score, reason: typeof result.reason === "string" ? result.reason : "" };
  } catch (err) {
    console.error("scoreJobRelevance: Ollama scoring failed, defaulting to 0", err);
    return { score: 0, reason: "Scoring unavailable (Ollama unreachable)." };
  }
}
