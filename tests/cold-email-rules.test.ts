// tests/cold-email-rules.test.ts
// Covers the cold-email prompt rules from ARCHITECTURE.md / task brief that
// are defensively enforced in code (not just via prompt instructions), since
// a local model is not guaranteed to comply:
//   1. Body must always open with "Dear Sir/Madam," regardless of whether a
//      contact name is known.
//   2. The hiring company's name must never appear in the body (generic
//      terms like "your team"/"your organization" instead).
// These are pure-function tests against enforceGreeting/stripCompanyNameMentions
// — no Ollama call needed.

import assert from "node:assert";
import { test } from "node:test";
import { enforceGreeting, stripCompanyNameMentions } from "../app/lib/cold-email";

test("enforceGreeting: leaves a correct 'Dear Sir/Madam,' greeting untouched", () => {
  const body = "Dear Sir/Madam,\n\nI am writing to express interest...";
  assert.equal(enforceGreeting(body), body);
});

test("enforceGreeting: replaces a name-based greeting with 'Dear Sir/Madam,'", () => {
  const body = "Dear John Smith,\n\nI am writing to express interest...";
  const result = enforceGreeting(body);
  assert.ok(result.startsWith("Dear Sir/Madam,"), "should start with the mandated greeting");
  assert.ok(!result.includes("John Smith"), "contact name should not remain in the greeting line");
});

test("enforceGreeting: replaces a 'Dear Hiring Manager,' style greeting", () => {
  const body = "Dear Hiring Manager,\n\nI am excited to apply...";
  const result = enforceGreeting(body);
  assert.ok(result.startsWith("Dear Sir/Madam,"));
});

test("enforceGreeting: prepends the greeting if the body has none at all", () => {
  const body = "I am excited to apply for this role.";
  const result = enforceGreeting(body);
  assert.ok(result.startsWith("Dear Sir/Madam,\n\nI am excited to apply"));
});

test("enforceGreeting: is idempotent (no double greeting on repeated application)", () => {
  const body = "Hello there,\n\nI am excited to apply.";
  const once = enforceGreeting(body);
  const twice = enforceGreeting(once);
  assert.equal(once, twice);
  assert.equal((twice.match(/Dear Sir\/Madam,/g) ?? []).length, 1);
});

test("stripCompanyNameMentions: removes a hiring company's name from the body", () => {
  const body = "I would love to join Acme Corp and contribute to Acme Corp's mission.";
  const result = stripCompanyNameMentions(body, "Acme Corp");
  assert.ok(!/Acme Corp/i.test(result), "company name should be fully removed");
  assert.ok(result.includes("your organization"), "should be replaced with a generic term");
});

test("stripCompanyNameMentions: is case-insensitive", () => {
  const body = "Working at ACME CORP would be a dream, and acme corp has great values.";
  const result = stripCompanyNameMentions(body, "Acme Corp");
  assert.ok(!/acme corp/i.test(result));
});

test("stripCompanyNameMentions: does not touch unrelated text, including the candidate's own former employer", () => {
  // Rule 3: candidate's own past employers (cited for achievements) are NOT
  // the hiring company and must be left intact.
  const body = "At Globex, I increased throughput by 30%. I'm excited about Acme Corp's opportunity.";
  const result = stripCompanyNameMentions(body, "Acme Corp");
  assert.ok(result.includes("Globex"), "candidate's own former employer must remain untouched");
  assert.ok(!result.includes("Acme Corp"), "hiring company name must be removed");
});

test("stripCompanyNameMentions: handles company names with regex special characters safely", () => {
  const body = "Join R&D+ Labs today! R&D+ Labs is great.";
  const result = stripCompanyNameMentions(body, "R&D+ Labs");
  assert.doesNotThrow(() => stripCompanyNameMentions(body, "R&D+ Labs"));
  assert.ok(!result.includes("R&D+ Labs"));
});

test("stripCompanyNameMentions: no-op when company name is empty", () => {
  const body = "Generic body text with no company mention.";
  assert.equal(stripCompanyNameMentions(body, ""), body);
});

test("combined defensive pipeline: greeting + company-name stripping together satisfy both rules", () => {
  const modelOutput = "Dear Jane Smith,\n\nI'm excited about the opportunity at Acme Corp. Acme Corp seems like a great place to grow.";
  let body = enforceGreeting(modelOutput);
  body = stripCompanyNameMentions(body, "Acme Corp");

  assert.ok(body.startsWith("Dear Sir/Madam,"), "rule 1: must open with Dear Sir/Madam,");
  assert.ok(!/Acme Corp/i.test(body), "rule 2: hiring company name must never appear in the body");
});
