// tests/resume-format.test.ts
// Covers the "JSON-echo bug" described in ARCHITECTURE.md / the task brief:
// structured array sections (experience/projects/education) must be rendered
// as human-readable plain text for LLM prompt input and final rendering —
// never a raw JSON.stringify() of the section. These tests assert the plain
// text renderer never emits JSON syntax (braces, raw quoted keys) for any
// section, and that it renders the expected human-readable structure.

import assert from "node:assert";
import { test } from "node:test";
import {
  formatResumePlainText,
  formatSectionPlainText,
} from "../app/lib/resume-format";
import { EMPTY_PARSED_RESUME, type ParsedResumeData } from "../app/lib/resume-types";

const SAMPLE: ParsedResumeData = {
  contact: {
    name: "Jane Doe",
    email: "jane@example.com",
    phone: "+1-555-0100",
    linkedin: "linkedin.com/in/janedoe",
    location: "Remote",
  },
  summary: "Senior backend engineer with 8 years of experience.",
  skills: ["TypeScript", "Node.js", "PostgreSQL"],
  experience: [
    {
      title: "Senior Engineer",
      company: "Acme Corp",
      location: "Remote",
      startDate: "Jan 2021",
      endDate: undefined,
      current: true,
      bullets: ["Led a team of 5 engineers", "Reduced latency by 40%"],
    },
    {
      title: "Software Engineer",
      company: "Globex",
      startDate: "2018",
      endDate: "2020",
      bullets: ["Built the payments service"],
    },
  ],
  education: [
    { degree: "B.S. Computer Science", institution: "State University", startDate: "2014", endDate: "2018" },
  ],
  certifications: [{ name: "AWS Certified Developer", issuer: "AWS", date: "2022" }],
  projects: [
    {
      name: "Open Source Tool",
      description: "A CLI tool for X",
      technologies: ["Rust", "CLI"],
      bullets: ["10k+ downloads"],
    },
  ],
  languages: [{ language: "English", proficiency: "Native" }],
};

function assertNoJsonSyntaxLeak(text: string, context: string) {
  // The plain-text renderer must never leak raw JSON object/array syntax —
  // this is exactly the bug class described in the task brief: a model fed
  // JSON.stringify(section) tends to echo back '{', '}', '"key":' patterns.
  assert.ok(!/[{}]/.test(text), `${context}: output should not contain JSON braces`);
  assert.ok(!/"\w+"\s*:/.test(text), `${context}: output should not contain JSON-style "key": patterns`);
}

test("formatSectionPlainText: experience renders human-readable text, not JSON", () => {
  const out = formatSectionPlainText(SAMPLE, "experience");
  assertNoJsonSyntaxLeak(out, "experience");
  assert.ok(out.includes("Senior Engineer at Acme Corp"), "should include role header");
  assert.ok(out.includes("Jan 2021 - Present"), "current role should render as Present");
  assert.ok(out.includes("* Led a team of 5 engineers"), "bullets should render with '* ' prefix");
  assert.ok(out.includes("Software Engineer at Globex"), "second entry should be present");
});

test("formatSectionPlainText: projects renders human-readable text, not JSON", () => {
  const out = formatSectionPlainText(SAMPLE, "projects");
  assertNoJsonSyntaxLeak(out, "projects");
  assert.ok(out.includes("Open Source Tool"));
  assert.ok(out.includes("Technologies: Rust, CLI"));
  assert.ok(out.includes("* 10k+ downloads"));
});

test("formatSectionPlainText: education renders human-readable text, not JSON", () => {
  const out = formatSectionPlainText(SAMPLE, "education");
  assertNoJsonSyntaxLeak(out, "education");
  assert.ok(out.includes("B.S. Computer Science - State University"));
  assert.ok(out.includes("2014 - 2018"));
});

test("formatSectionPlainText: certifications and languages avoid JSON syntax", () => {
  const certs = formatSectionPlainText(SAMPLE, "certifications");
  const langs = formatSectionPlainText(SAMPLE, "languages");
  assertNoJsonSyntaxLeak(certs, "certifications");
  assertNoJsonSyntaxLeak(langs, "languages");
  assert.ok(certs.includes("AWS Certified Developer (AWS) - 2022"));
  assert.ok(langs.includes("English (Native)"));
});

test("formatSectionPlainText: skills is a plain comma-separated line", () => {
  const out = formatSectionPlainText(SAMPLE, "skills");
  assert.equal(out, "TypeScript, Node.js, PostgreSQL");
  assertNoJsonSyntaxLeak(out, "skills");
});

test("formatSectionPlainText: contact renders label: value lines", () => {
  const out = formatSectionPlainText(SAMPLE, "contact");
  assertNoJsonSyntaxLeak(out, "contact");
  assert.ok(out.includes("Name: Jane Doe"));
  assert.ok(out.includes("Email: jane@example.com"));
});

test("formatSectionPlainText: handles empty sections gracefully without throwing", () => {
  for (const section of [
    "contact",
    "summary",
    "skills",
    "experience",
    "education",
    "certifications",
    "projects",
    "languages",
  ] as const) {
    const out = formatSectionPlainText(EMPTY_PARSED_RESUME, section);
    assert.equal(typeof out, "string");
    assertNoJsonSyntaxLeak(out, `empty ${section}`);
  }
});

test("formatResumePlainText: full resume concatenates all sections with headings, no JSON leak", () => {
  const out = formatResumePlainText(SAMPLE);
  assertNoJsonSyntaxLeak(out, "full resume");
  assert.ok(out.includes("EXPERIENCE"));
  assert.ok(out.includes("PROJECTS"));
  assert.ok(out.includes("EDUCATION"));
  assert.ok(out.includes("SKILLS"));
  // Section order should be stable (contact/summary/skills before experience, etc.)
  const skillsIdx = out.indexOf("SKILLS");
  const experienceIdx = out.indexOf("EXPERIENCE");
  assert.ok(skillsIdx < experienceIdx, "SKILLS should render before EXPERIENCE");
});
