// Shared client-side API helper. Defensive by design: Dev-Core's API routes may not
// exist yet or may error during parallel development, so every call surfaces a typed
// result instead of throwing, and callers always have an explicit error state to render.

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number };

/**
 * Fetch JSON from an internal API route defensively. Never throws — callers get a
 * discriminated union and are expected to render a loading/empty/error state based on it.
 */
export async function apiGet<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init });
    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      try {
        const body = await res.json();
        if (body?.error) message = body.error;
      } catch {
        // ignore unparsable error body
      }
      return { ok: false, error: message, status: res.status };
    }
    const data = (await res.json()) as T;
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error — is the server running?",
    };
  }
}

export async function apiMutate<T>(
  url: string,
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  body?: unknown
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      try {
        const body = await res.json();
        if (body?.error) message = body.error;
      } catch {
        // ignore unparsable error body
      }
      return { ok: false, error: message, status: res.status };
    }
    // Some mutation endpoints may return 204/no body.
    const text = await res.text();
    const data = text ? (JSON.parse(text) as T) : (undefined as T);
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error — is the server running?",
    };
  }
}
