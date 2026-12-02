// POST /api/resume/upload
// multipart/form-data with a "file" field (pdf, docx, or plain text).
// Extracts raw text, parses it into structured JSON via Ollama, saves a new
// Resume row with status "uploaded".
//
// Response 200: { resume: Resume } (parsedData/aiSuggestions returned as parsed objects, not strings)
// Response 400: { error: string }

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/api-helpers";
import { extractRawText, parseResumeToJson } from "@/lib/resume-parse";
import { saveUploadedFile } from "@/lib/storage";

const ALLOWED_EXTENSIONS = [".pdf", ".docx", ".txt", ".md"];
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export async function POST(req: NextRequest) {
  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return jsonError("Request must be multipart/form-data with a 'file' field.", 400);
  }

  const file = formData.get("file");
  if (!file || !(file instanceof File)) {
    return jsonError("Missing 'file' field.", 400);
  }

  const lowerName = file.name.toLowerCase();
  const ok = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  if (!ok) {
    return jsonError(`Unsupported file type. Allowed: ${ALLOWED_EXTENSIONS.join(", ")}`, 400);
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return jsonError("File too large (max 10MB).", 400);
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  let rawText: string;
  try {
    rawText = await extractRawText(buffer, file.name, file.type);
  } catch (err) {
    return jsonError(
      `Failed to extract text from file: ${err instanceof Error ? err.message : String(err)}`,
      400
    );
  }

  if (!rawText.trim()) {
    return jsonError("Could not extract any text from the uploaded file.", 400);
  }

  const filePath = await saveUploadedFile(buffer, file.name);
  const parsedData = await parseResumeToJson(rawText);

  const resume = await prisma.resume.create({
    data: {
      fileName: file.name,
      filePath,
      rawText,
      parsedData: JSON.stringify(parsedData),
      aiSuggestions: JSON.stringify([]),
      status: "uploaded",
    },
  });

  return NextResponse.json({
    resume: {
      ...resume,
      parsedData,
      aiSuggestions: [],
    },
  });
}
