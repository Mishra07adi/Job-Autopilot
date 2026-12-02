// lib/storage.ts
// Local filesystem storage for uploaded resume files. Files live under app/uploads
// (gitignored except .gitkeep), named with a random prefix to avoid collisions.

import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const UPLOAD_DIR = path.join(process.cwd(), "uploads");

/** Saves a file buffer under app/uploads and returns the absolute path written. */
export async function saveUploadedFile(buffer: Buffer, originalFileName: string): Promise<string> {
  await mkdir(UPLOAD_DIR, { recursive: true });
  const ext = path.extname(originalFileName) || "";
  const safeName = `${Date.now()}-${randomUUID()}${ext}`;
  const fullPath = path.join(UPLOAD_DIR, safeName);
  await writeFile(fullPath, buffer);
  return fullPath;
}
