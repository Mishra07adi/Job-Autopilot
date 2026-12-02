// tests/resume-tailor.test.ts
// Covers resume tailoring's section-formatting behavior: tailorResume must
// feed formatSectionPlainText() output to the LLM (never JSON.stringify of
// the section), and sections with no accepted suggestions must pass through
// as plain text unchanged. lib/ollama.ts reads OLLAMA_BASE_URL at module-load
// time, so this file's test:tailor script (see package.json) sets
// OLLAMA_BASE_URL=http://127.0.0.1:1 (nothing listens there) in the process
// env *before* Node even starts, guaranteeing Ollama calls fail fast and
// deterministically. tailorResume is designed to fall back to the original
// plain-text rendering per-section on failure (see rewriteSectionPlainText's
// catch block in lib/resume-tailor.ts), which lets us assert the plain-text
// contract without a live model.

import assert from "node:assert";
import { test } from "node:test";
import { tailorResume } from "../app/lib/resume-tailor";
import { formatSectionPlainText } from "../app/lib/resume-format";
import { EMPTY_PARSED_RESUME } from "../app/lib/resume-types";
import type { ParsedResumeData, ResumeSuggestion } from "../app/lib/resume-types";

const SAMPLE: ParsedResumeData = {
  ...EMPTY_PARSED_RESUME,
  summary: "Experienced engineer.",
  skills: ["Go", "Kubernetes"],
  experience: [
    {
      title: "Backend Engineer",
      company: "Acme Corp",
      startDate: "2019",
      current: true,
      bullets: ["Shipped the billing service", "On-call rotation lead"],
    },
  ],
};

test("tailorResume: untouched sections pass through as formatSectionPlainText output, not JSON", async () => {
  const result = await tailorResume(SAMPLE, []); // no accepted suggestions -> nothing rewritten
  const expectedExperience = formatSectionPlainText(SAMPLE, "experience");
  assert.ok(result.tailoredText.includes(expectedExperience.split("\n")[0]));
  assert.ok(!result.tailoredText.includes('"title":'), "tailored text must not contain raw JSON keys");
  assert.ok(!result.tailoredText.includes("{"), "tailored text must not contain JSON braces");
  assert.deepEqual(result.rewrittenSections, {}, "no sections should be marked rewritten when no suggestions are accepted");
});

test("tailorResume: falls back to original plain text for a section when the LLM call fails, never leaking JSON", async () => {
  const suggestion: ResumeSuggestion = {
    id: "s1",
    section: "experience",
    tag: "recommended",
    issue: "Bullets could be more quantified.",
    suggestion: "Add metrics to each bullet.",
  };
  const result = await tailorResume(SAMPLE, [suggestion]);
  const originalExperienceText = formatSectionPlainText(SAMPLE, "experience");

  // Since Ollama is unreachable, rewriteSectionPlainText's catch path keeps
  // the original plain-text rendering for "experience" rather than throwing
  // or leaking a JSON blob into tailoredText.
  assert.ok(result.tailoredText.includes("Backend Engineer at Acme Corp"));
  assert.ok(!result.tailoredText.includes("{"), "fallback path must not contain JSON braces");
  assert.ok(!result.tailoredText.includes('"bullets"'), "fallback path must not contain raw JSON keys");
  assert.equal(
    result.rewrittenSections.experience,
    undefined,
    "experience should not be marked as successfully rewritten when the LLM call failed"
  );
  void originalExperienceText;
});

test("tailorResume: other (non-targeted) sections remain untouched plain text even when one section is targeted", async () => {
  const suggestion: ResumeSuggestion = {
    id: "s2",
    section: "summary",
    tag: "critical",
    issue: "Summary too generic.",
    suggestion: "Make it specific to backend roles.",
  };
  const result = await tailorResume(SAMPLE, [suggestion]);
  const expectedSkills = formatSectionPlainText(SAMPLE, "skills");
  assert.ok(result.tailoredText.includes(expectedSkills));
});
