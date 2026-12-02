// lib/resume-tailor.ts
// Applies accepted suggestions to a resume by rewriting affected sections via
// Ollama. Each section is fed to the LLM as plain text (formatSectionPlainText),
// never as JSON.stringify(section) — see resume-format.ts header comment for why.

import { ollamaGenerate } from "./ollama";
import { formatSectionPlainText } from "./resume-format";
import type { ParsedResumeData, ResumeSectionKey, ResumeSuggestion } from "./resume-types";

const TAILOR_SYSTEM_PROMPT = `You rewrite ONE section of a resume based on specific feedback.
Rules:
- Output ONLY the rewritten section content as plain text (no JSON, no markdown fences, no headers/titles, no commentary).
- Preserve the same kind of structure the input had (e.g. if given a list of roles with bullet points, return roles with bullet points in the same plain-text style: "- Title at Company (dates)" then indented "* bullet" lines).
- Do not invent companies, dates, degrees, or metrics that are not implied by the input.
- Keep it concise and ATS-friendly (plain text, no special characters, no tables).`;

/**
 * Rewrites a single resume section as plain text via Ollama, given the
 * section's current plain-text rendering and the suggestions to apply.
 */
async function rewriteSectionPlainText(
  sectionPlainText: string,
  section: ResumeSectionKey,
  suggestions: ResumeSuggestion[]
): Promise<string> {
  const feedback = suggestions
    .map((s, i) => `${i + 1}. [${s.tag}] ${s.issue} -> ${s.suggestion}`)
    .join("\n");

  const prompt = `Section: ${section}

Current content (plain text):
${sectionPlainText}

Feedback to apply:
${feedback}

Rewrite the "${section}" section content applying this feedback. Return plain text only, matching the structural style of the current content.`;

  const rewritten = await ollamaGenerate({
    system: TAILOR_SYSTEM_PROMPT,
    prompt,
    temperature: 0.4,
  });
  return rewritten.trim();
}

export interface TailorResult {
  /** Plain-text rendering of each rewritten section, keyed by section name. */
  rewrittenSections: Partial<Record<ResumeSectionKey, string>>;
  /** Full tailored resume as plain text (rewritten sections + untouched sections). */
  tailoredText: string;
}

/**
 * Tailors a resume by rewriting only the sections referenced by `acceptedSuggestions`.
 * Untouched sections are rendered via formatSectionPlainText as-is.
 */
export async function tailorResume(
  data: ParsedResumeData,
  acceptedSuggestions: ResumeSuggestion[]
): Promise<TailorResult> {
  const bySection = new Map<ResumeSectionKey, ResumeSuggestion[]>();
  for (const s of acceptedSuggestions) {
    const list = bySection.get(s.section) ?? [];
    list.push(s);
    bySection.set(s.section, list);
  }

  const allSections: ResumeSectionKey[] = [
    "contact",
    "summary",
    "skills",
    "experience",
    "projects",
    "education",
    "certifications",
    "languages",
  ];

  const rewrittenSections: Partial<Record<ResumeSectionKey, string>> = {};
  const sectionTexts: Record<string, string> = {};

  for (const section of allSections) {
    const currentPlainText = formatSectionPlainText(data, section);
    const suggestionsForSection = bySection.get(section);

    if (suggestionsForSection && suggestionsForSection.length > 0) {
      try {
        const rewritten = await rewriteSectionPlainText(currentPlainText, section, suggestionsForSection);
        rewrittenSections[section] = rewritten;
        sectionTexts[section] = rewritten;
      } catch (err) {
        console.error(`tailorResume: failed to rewrite section "${section}", keeping original`, err);
        sectionTexts[section] = currentPlainText;
      }
    } else {
      sectionTexts[section] = currentPlainText;
    }
  }

  const titleBySection: Record<ResumeSectionKey, string> = {
    contact: "CONTACT",
    summary: "SUMMARY",
    skills: "SKILLS",
    experience: "EXPERIENCE",
    projects: "PROJECTS",
    education: "EDUCATION",
    certifications: "CERTIFICATIONS",
    languages: "LANGUAGES",
  };

  const tailoredText = allSections
    .map((section) => {
      const title = titleBySection[section];
      return `${title}\n${"-".repeat(title.length)}\n${sectionTexts[section]}`;
    })
    .join("\n\n");

  return { rewrittenSections, tailoredText };
}
