// lib/resume-format.ts
//
// IMPORTANT: formatSectionPlainText is the single place that turns a structured
// resume section (experience[], education[], projects[], etc.) into human-
// readable plain text. This text is fed BOTH into the Ollama tailoring prompt
// AND used for final rendering (download, preview). Never JSON.stringify() a
// section and hand that to the LLM — small local models tend to echo
// JSON-ish text back (stray braces/quotes/keys) that then renders badly
// everywhere downstream. Keep this the only path in and out.

import type {
  ParsedResumeData,
  ResumeCertificationEntry,
  ResumeEducationEntry,
  ResumeExperienceEntry,
  ResumeLanguageEntry,
  ResumeProjectEntry,
  ResumeSectionKey,
} from "./resume-types";

function line(label: string, value: string | undefined | null): string[] {
  return value && value.trim().length > 0 ? [`${label}: ${value.trim()}`] : [];
}

function formatExperience(entries: ResumeExperienceEntry[]): string {
  if (entries.length === 0) return "(no experience entries)";
  return entries
    .map((e, idx) => {
      const header = [e.title, e.company].filter(Boolean).join(" at ") || `Role ${idx + 1}`;
      const dates = [e.startDate, e.current ? "Present" : e.endDate].filter(Boolean).join(" - ");
      const lines: string[] = [`- ${header}${dates ? ` (${dates})` : ""}`];
      if (e.location) lines.push(`  Location: ${e.location}`);
      for (const b of e.bullets ?? []) {
        if (b && b.trim()) lines.push(`  * ${b.trim()}`);
      }
      return lines.join("\n");
    })
    .join("\n\n");
}

function formatEducation(entries: ResumeEducationEntry[]): string {
  if (entries.length === 0) return "(no education entries)";
  return entries
    .map((e, idx) => {
      const header = [e.degree, e.institution].filter(Boolean).join(" - ") || `Education ${idx + 1}`;
      const dates = [e.startDate, e.endDate].filter(Boolean).join(" - ");
      const lines: string[] = [`- ${header}${dates ? ` (${dates})` : ""}`];
      if (e.location) lines.push(`  Location: ${e.location}`);
      if (e.gpa) lines.push(`  GPA: ${e.gpa}`);
      return lines.join("\n");
    })
    .join("\n\n");
}

function formatProjects(entries: ResumeProjectEntry[]): string {
  if (entries.length === 0) return "(no project entries)";
  return entries
    .map((p, idx) => {
      const header = p.name || `Project ${idx + 1}`;
      const lines: string[] = [`- ${header}`];
      if (p.description) lines.push(`  ${p.description.trim()}`);
      if (p.technologies && p.technologies.length > 0) {
        lines.push(`  Technologies: ${p.technologies.join(", ")}`);
      }
      for (const b of p.bullets ?? []) {
        if (b && b.trim()) lines.push(`  * ${b.trim()}`);
      }
      if (p.url) lines.push(`  URL: ${p.url}`);
      return lines.join("\n");
    })
    .join("\n\n");
}

function formatCertifications(entries: ResumeCertificationEntry[]): string {
  if (entries.length === 0) return "(no certifications)";
  return entries
    .map((c) => {
      const parts = [c.name, c.issuer ? `(${c.issuer})` : null, c.date ? `- ${c.date}` : null].filter(
        Boolean
      );
      return `- ${parts.join(" ")}`;
    })
    .join("\n");
}

function formatLanguages(entries: ResumeLanguageEntry[]): string {
  if (entries.length === 0) return "(no languages listed)";
  return entries
    .map((l) => `- ${[l.language, l.proficiency ? `(${l.proficiency})` : null].filter(Boolean).join(" ")}`)
    .join("\n");
}

function formatSkills(skills: string[]): string {
  if (skills.length === 0) return "(no skills listed)";
  return skills.join(", ");
}

function formatContact(data: ParsedResumeData): string {
  const c = data.contact ?? {};
  return [
    ...line("Name", c.name),
    ...line("Email", c.email),
    ...line("Phone", c.phone),
    ...line("LinkedIn", c.linkedin),
    ...line("Location", c.location),
    ...line("Website", c.website),
  ].join("\n");
}

/**
 * Renders one section of a ParsedResumeData as human-readable plain text.
 * Used both as LLM prompt input (tailoring) and for final section rendering
 * (download / preview) — the one shared path, by design.
 */
export function formatSectionPlainText(data: ParsedResumeData, section: ResumeSectionKey): string {
  switch (section) {
    case "contact":
      return formatContact(data);
    case "summary":
      return data.summary?.trim() || "(no summary)";
    case "skills":
      return formatSkills(data.skills ?? []);
    case "experience":
      return formatExperience(data.experience ?? []);
    case "education":
      return formatEducation(data.education ?? []);
    case "certifications":
      return formatCertifications(data.certifications ?? []);
    case "projects":
      return formatProjects(data.projects ?? []);
    case "languages":
      return formatLanguages(data.languages ?? []);
    default:
      return "";
  }
}

/** Renders the entire resume as plain text (contact block + all sections, in order). */
export function formatResumePlainText(data: ParsedResumeData): string {
  const order: { key: ResumeSectionKey; title: string }[] = [
    { key: "contact", title: "CONTACT" },
    { key: "summary", title: "SUMMARY" },
    { key: "skills", title: "SKILLS" },
    { key: "experience", title: "EXPERIENCE" },
    { key: "projects", title: "PROJECTS" },
    { key: "education", title: "EDUCATION" },
    { key: "certifications", title: "CERTIFICATIONS" },
    { key: "languages", title: "LANGUAGES" },
  ];
  return order
    .map(({ key, title }) => `${title}\n${"-".repeat(title.length)}\n${formatSectionPlainText(data, key)}`)
    .join("\n\n");
}
