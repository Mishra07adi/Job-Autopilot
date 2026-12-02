// lib/cold-email.ts
// Drafts a personalized cold email for a Job + optional HRContact + resume via
// Ollama. Hard rules (enforced both in the prompt AND defensively post-hoc):
//   1. Body always opens with "Dear Sir/Madam," regardless of whether a
//      contact name is known (recruiting inboxes are often shared/generic;
//      this is a deliberate project choice, not a parsing gap).
//   2. The hiring company's name must NEVER appear in the body — only
//      generic terms like "your team" / "your organization". The subject
//      line MAY mention the company.
//   3. The candidate's own past employers (from their resume) MAY be cited
//      for quantified achievements — rule 2 only restricts the *hiring*
//      company's name, not the candidate's work history.
//   4. Ends with a signature block built from the candidate's real contact
//      info (name/email/phone/linkedin) pulled from parsed resume data —
//      never invented.

import { ollamaGenerate } from "./ollama";
import { formatResumePlainText } from "./resume-format";
import type { ParsedResumeData } from "./resume-types";

export interface ColdEmailJobInput {
  title: string;
  company: string;
  description: string;
}

export interface ColdEmailContactInput {
  name?: string | null;
  role?: string | null;
}

export interface DraftedColdEmail {
  subject: string;
  body: string;
}

const GENERATE_SYSTEM_PROMPT = `You draft a cold outreach email from a job candidate to a company's hiring team.
STRICT RULES (never break these):
1. The email body must start with the exact greeting line "Dear Sir/Madam," on its own line, every single time — even if a contact name is provided. Never use the contact's name as the greeting.
2. NEVER write the hiring company's name anywhere in the body of the email. Refer to the company only with generic phrases like "your team", "your organization", or "your company". (The company name is allowed in the subject line, but not the body.)
3. You MAY mention the candidate's own past employers from their resume to cite specific, quantified achievements (e.g. "increased throughput by 30% at <candidate's former company>") — that rule only restricts naming the HIRING company, not the candidate's own work history.
4. End the body with a professional signature block using ONLY the candidate's real contact details provided to you (name, email, phone, LinkedIn). Do not invent any contact detail that was not given to you; omit a line if that detail is missing.
5. Keep the email concise (150-250 words in the body), professional, and specific to the job description provided.

Output ONLY a single JSON object, no prose, no markdown fences:
{ "subject": "<email subject, may mention the company>", "body": "<full email body, following all rules above, including the signature block>" }`;

function buildSignatureFacts(resume: ParsedResumeData): string {
  const c = resume.contact ?? {};
  const lines: string[] = [];
  if (c.name) lines.push(`Name: ${c.name}`);
  if (c.email) lines.push(`Email: ${c.email}`);
  if (c.phone) lines.push(`Phone: ${c.phone}`);
  if (c.linkedin) lines.push(`LinkedIn: ${c.linkedin}`);
  return lines.length > 0 ? lines.join("\n") : "(no contact details available)";
}

/** Strips the hiring company's name from text as a defensive post-check (best effort). */
export function stripCompanyNameMentions(text: string, companyName: string): string {
  const trimmed = companyName.trim();
  if (!trimmed) return text;
  // Escape regex special chars in the company name.
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`\\b${escaped}\\b`, "gi");
  return text.replace(pattern, "your organization");
}

/** Ensures the body opens with "Dear Sir/Madam," regardless of what the model produced. */
export function enforceGreeting(body: string): string {
  const trimmed = body.trimStart();
  const greetingLineRegex = /^Dear\s+[^,\n]*,/i;
  if (greetingLineRegex.test(trimmed) && /^Dear Sir\/Madam,/i.test(trimmed)) {
    return trimmed;
  }
  if (greetingLineRegex.test(trimmed)) {
    // Model used some other greeting (e.g. a name) — replace just that line.
    return trimmed.replace(greetingLineRegex, "Dear Sir/Madam,");
  }
  return `Dear Sir/Madam,\n\n${trimmed}`;
}

/**
 * Drafts a cold email for a job via Ollama, then applies defensive post-processing
 * to guarantee the greeting and no-company-in-body rules hold even if the model
 * output didn't fully comply.
 */
export async function generateColdEmail(
  job: ColdEmailJobInput,
  contact: ColdEmailContactInput | null,
  resume: ParsedResumeData
): Promise<DraftedColdEmail> {
  const resumeText = formatResumePlainText(resume);
  const signatureFacts = buildSignatureFacts(resume);
  const contactLine = contact?.name
    ? `A contact name is on file (${contact.name}${contact.role ? `, ${contact.role}` : ""}), but you must still greet with "Dear Sir/Madam," — never use this name as the greeting.`
    : "No specific contact name is known.";

  const prompt = `Job Title: ${job.title}
Hiring Company (DO NOT mention this name anywhere in the body; subject line only): ${job.company}
Job Description:
${job.description.slice(0, 3000)}

${contactLine}

Candidate resume (for context on relevant experience/achievements to cite):
${resumeText.slice(0, 6000)}

Candidate's real contact details for the signature block (use exactly these, omit missing ones, never invent):
${signatureFacts}

Draft the cold outreach email now, following every rule in the system prompt exactly.`;

  const raw = await ollamaGenerate({
    system: GENERATE_SYSTEM_PROMPT,
    prompt,
    temperature: 0.5,
  });

  let parsed: { subject?: unknown; body?: unknown };
  try {
    const { extractJson } = await import("./ollama");
    parsed = extractJson<{ subject?: unknown; body?: unknown }>(raw);
  } catch {
    // Fallback: if the model ignored the JSON instruction entirely, treat the
    // whole response as the body and synthesize a generic subject.
    parsed = { subject: `Application for ${job.title}`, body: raw };
  }

  const subject = typeof parsed.subject === "string" && parsed.subject.trim() ? parsed.subject.trim() : `Application for ${job.title}`;
  let body = typeof parsed.body === "string" && parsed.body.trim() ? parsed.body.trim() : raw.trim();

  // Defensive post-processing — guarantees the rules hold regardless of model compliance.
  body = enforceGreeting(body);
  body = stripCompanyNameMentions(body, job.company);
  // Subject lines are allowed to mention the company, so no stripping there.

  return { subject, body };
}
