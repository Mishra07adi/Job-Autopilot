// lib/resume-analyze.ts
// ATS scoring + suggestion generation for a parsed resume, via Ollama.

import { randomUUID } from "node:crypto";
import { ollamaGenerateJson } from "./ollama";
import { formatResumePlainText } from "./resume-format";
import type { AtsAnalysis, ParsedResumeData, ResumeSectionKey, ResumeSuggestion, SuggestionTag } from "./resume-types";

const VALID_SECTIONS: ResumeSectionKey[] = [
  "contact",
  "summary",
  "skills",
  "experience",
  "education",
  "certifications",
  "projects",
  "languages",
];
const VALID_TAGS: SuggestionTag[] = ["critical", "recommended", "optional"];

const ANALYZE_SYSTEM_PROMPT = `You are an ATS (Applicant Tracking System) resume reviewer.
Given a resume's plain-text content, output ONLY a single JSON object, no prose, no markdown fences:
{
  "atsScore": <integer 0-100>,
  "suggestions": [
    { "section": "<one of: contact|summary|skills|experience|education|certifications|projects|languages>",
      "tag": "<one of: critical|recommended|optional>",
      "issue": "<short description of the problem>",
      "suggestion": "<concrete, actionable fix>" }
  ]
}
Scoring guidance:
- critical: missing contact info, no quantified achievements, no relevant skills section, major ATS parsing risks.
- recommended: weak bullet phrasing, missing keywords, inconsistent dates, generic summary.
- optional: stylistic polish, minor additions.
Give at least 3 and at most 10 suggestions, covering a mix of sections actually present in the resume.
"section" must exactly match one of the listed keys — this is used to route suggestions programmatically.`;

function sanitizeSuggestions(raw: unknown): ResumeSuggestion[] {
  if (!Array.isArray(raw)) return [];
  const out: ResumeSuggestion[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const obj = item as Record<string, unknown>;
    const section = typeof obj.section === "string" ? obj.section : "";
    const tag = typeof obj.tag === "string" ? obj.tag : "";
    if (!VALID_SECTIONS.includes(section as ResumeSectionKey)) continue;
    if (!VALID_TAGS.includes(tag as SuggestionTag)) continue;
    out.push({
      id: randomUUID(),
      section: section as ResumeSectionKey,
      tag: tag as SuggestionTag,
      issue: typeof obj.issue === "string" ? obj.issue : "",
      suggestion: typeof obj.suggestion === "string" ? obj.suggestion : "",
    });
  }
  return out;
}

function clampScore(score: unknown): number {
  const n = typeof score === "number" ? score : Number(score);
  if (!Number.isFinite(n)) return 50;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** Analyzes a parsed resume for ATS score + tagged, section-routed suggestions. */
export async function analyzeResume(data: ParsedResumeData): Promise<AtsAnalysis> {
  const plainText = formatResumePlainText(data);

  try {
    const result = await ollamaGenerateJson<{ atsScore?: unknown; suggestions?: unknown }>({
      system: ANALYZE_SYSTEM_PROMPT,
      prompt: `Review this resume and return the JSON analysis:\n\n${plainText.slice(0, 12000)}`,
      temperature: 0.2,
    });
    const suggestions = sanitizeSuggestions(result.suggestions);
    return {
      atsScore: clampScore(result.atsScore),
      suggestions,
    };
  } catch (err) {
    console.error("analyzeResume: Ollama analysis failed, returning minimal fallback", err);
    return {
      atsScore: 50,
      suggestions: [
        {
          id: randomUUID(),
          section: "summary",
          tag: "recommended",
          issue: "Automated analysis unavailable (Ollama unreachable).",
          suggestion: "Retry analysis once the local AI model is reachable.",
        },
      ],
    };
  }
}
