// lib/api-helpers.ts
// Small shared helpers for API route handlers — consistent JSON error shape.

import { NextResponse } from "next/server";

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export function parseIntParam(value: string | null): number | null {
  if (value === null) return null;
  const n = Number(value);
  if (!Number.isInteger(n)) return null;
  return n;
}

/**
 * Sanitizes a string for safe use inside a Content-Disposition filename="" value.
 * User-controlled filenames (the original uploaded resume's name, only
 * extension-stripped before reaching here) aren't otherwise validated against
 * quote/CRLF characters that could inject extra header directives — strip anything
 * that isn't a normal filename character.
 */
export function sanitizeFilenamePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9 ._-]/g, "_").slice(0, 150) || "file";
}
