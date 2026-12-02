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
