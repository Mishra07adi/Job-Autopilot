// lib/resume-parse.ts
// Extracts raw text from an uploaded resume file (PDF, DOCX, or plain text),
// then uses Ollama to turn that raw text into structured JSON matching
// ParsedResumeData (lib/resume-types.ts).

import mammoth from "mammoth";
// Statically import the pdfjs-dist worker module (the same "legacy" build
// pdf-parse uses internally). In Node, pdfjs-dist always runs with its real
// worker disabled and instead builds a "fake" in-process worker. Normally it
// does this by dynamically `import()`-ing `GlobalWorkerOptions.workerSrc`
// (a *path string*, defaulting to the relative "./pdf.worker.mjs") — under
// Next.js/Turbopack dev bundling, pdf-parse/pdfjs-dist get re-chunked into
// files that live at different paths than the real package, so that
// path-based import fails with "Cannot find module '.../chunks/pdf.worker.mjs'".
// pdfjs-dist's PDFWorker has a documented escape hatch for exactly this: if
// `globalThis.pdfjsWorker.WorkerMessageHandler` is already set, it's used
// directly and the path-based `import()` is never attempted at all. Since
// this is a real, static ES import (not a runtime-computed path), Turbopack
// bundles it normally and there's no path resolution to break.
import { WorkerMessageHandler } from "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { ollamaGenerateJson } from "./ollama";
import { EMPTY_PARSED_RESUME, normalizeParsedResume, type ParsedResumeData } from "./resume-types";

declare global {
  var pdfjsWorker: { WorkerMessageHandler: typeof WorkerMessageHandler } | undefined;
}

function ensurePdfWorkerConfigured() {
  globalThis.pdfjsWorker ??= { WorkerMessageHandler };
}

export class ResumeParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResumeParseError";
  }
}

/** Extracts raw text from a file buffer based on its mime type / extension. */
export async function extractRawText(buffer: Buffer, fileName: string, mimeType?: string): Promise<string> {
  const lowerName = fileName.toLowerCase();
  const isPdf = mimeType === "application/pdf" || lowerName.endsWith(".pdf");
  const isDocx =
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    lowerName.endsWith(".docx");

  if (isPdf) {
    ensurePdfWorkerConfigured();
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      return result.text ?? "";
    } finally {
      await parser.destroy?.();
    }
  }

  if (isDocx) {
    const result = await mammoth.extractRawText({ buffer });
    return result.value ?? "";
  }

  // Plain text fallback (.txt, .md, or anything else — best effort decode).
  return buffer.toString("utf-8");
}

const PARSE_SYSTEM_PROMPT = `You are a precise resume parser. You convert raw resume text into a single JSON object.
Rules:
- Output ONLY a single JSON object. No prose, no markdown code fences, no explanations.
- Use exactly this shape (omit nothing, use empty string/array when unknown):
{
  "contact": { "name": "", "email": "", "phone": "", "linkedin": "", "location": "", "website": "" },
  "summary": "",
  "skills": ["string", ...],
  "experience": [{ "title": "", "company": "", "location": "", "startDate": "", "endDate": "", "current": false, "bullets": ["string", ...] }],
  "education": [{ "degree": "", "institution": "", "location": "", "startDate": "", "endDate": "", "gpa": "" }],
  "certifications": [{ "name": "", "issuer": "", "date": "" }],
  "projects": [{ "name": "", "description": "", "technologies": ["string", ...], "url": "", "bullets": ["string", ...] }],
  "languages": [{ "language": "", "proficiency": "" }]
}
- Dates should stay as written in the resume (e.g. "Jan 2021", "2021", "2021-01").
- "current": true only if the role is explicitly marked as present/ongoing.
- Do not invent data that is not present in the text.`;

/** Parses raw resume text into structured JSON via Ollama, with a safe fallback. */
export async function parseResumeToJson(rawText: string): Promise<ParsedResumeData> {
  const trimmed = rawText.trim();
  if (!trimmed) return EMPTY_PARSED_RESUME;

  try {
    const result = await ollamaGenerateJson<Partial<ParsedResumeData>>({
      system: PARSE_SYSTEM_PROMPT,
      prompt: `Parse this resume text into the JSON shape described in the system prompt:\n\n${trimmed.slice(
        0,
        12000
      )}`,
      temperature: 0.1,
    });
    return normalizeParsedResume(result);
  } catch (err) {
    // Model unreachable or returned garbage — degrade gracefully rather than
    // failing the whole upload. The caller still has rawText to fall back on.
    console.error("parseResumeToJson: Ollama parse failed, returning empty structure", err);
    return EMPTY_PARSED_RESUME;
  }
}
