// lib/ollama.ts
// Thin client for a local Ollama server. Used for resume parsing, ATS scoring,
// resume tailoring, job-relevance scoring, and cold-email drafting.
//
// Env vars:
//   OLLAMA_BASE_URL  (default "http://localhost:11434")
//   OLLAMA_MODEL     (default "qwen2.5:7b")

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "qwen2.5:7b";

export class OllamaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OllamaError";
  }
}

/** Basic reachability check used by /api/health. */
export async function pingOllama(): Promise<{ ok: boolean; detail?: string }> {
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/tags`, {
      method: "GET",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return { ok: false, detail: `HTTP ${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Extracts the first top-level JSON object/array substring from a string.
 * Local text models often wrap JSON in prose or markdown code fences despite
 * instructions not to — this recovers the payload defensively.
 */
export function extractJson<T = unknown>(text: string): T {
  let candidate = text.trim();
  const fenced = candidate.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidate = fenced[1].trim();

  const firstBrace = candidate.indexOf("{");
  const firstBracket = candidate.indexOf("[");
  let start = -1;
  let openChar = "{";
  let closeChar = "}";
  if (firstBrace === -1 && firstBracket === -1) {
    throw new OllamaError(`No JSON object/array found in model output: ${text.slice(0, 200)}`);
  }
  if (firstBrace === -1 || (firstBracket !== -1 && firstBracket < firstBrace)) {
    start = firstBracket;
    openChar = "[";
    closeChar = "]";
  } else {
    start = firstBrace;
  }

  let depth = 0;
  let end = -1;
  let inString = false;
  let escape = false;
  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end === -1) {
    throw new OllamaError(`Unterminated JSON in model output: ${text.slice(0, 200)}`);
  }
  const jsonStr = candidate.slice(start, end + 1);
  try {
    return JSON.parse(jsonStr) as T;
  } catch (err) {
    throw new OllamaError(
      `Failed to parse JSON from model output: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

export interface GenerateOptions {
  system?: string;
  prompt: string;
  /** If true, asks Ollama to constrain output to valid JSON via format: "json". */
  json?: boolean;
  temperature?: number;
  model?: string;
}

/** Calls Ollama's /api/generate (non-streaming) and returns the raw text response. */
export async function ollamaGenerate(opts: GenerateOptions): Promise<string> {
  const body: Record<string, unknown> = {
    model: opts.model ?? OLLAMA_MODEL,
    prompt: opts.prompt,
    system: opts.system,
    stream: false,
    options: {
      temperature: opts.temperature ?? 0.3,
    },
  };
  if (opts.json) body.format = "json";

  let res: Response;
  try {
    res = await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (err) {
    throw new OllamaError(
      `Could not reach Ollama at ${OLLAMA_BASE_URL}: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new OllamaError(`Ollama returned HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  const data = (await res.json()) as { response?: string };
  if (typeof data.response !== "string") {
    throw new OllamaError("Ollama response missing 'response' field");
  }
  return data.response;
}

/** Calls Ollama expecting JSON output, with extraction/parse fallback. */
export async function ollamaGenerateJson<T = unknown>(
  opts: Omit<GenerateOptions, "json">
): Promise<T> {
  const text = await ollamaGenerate({ ...opts, json: true });
  return extractJson<T>(text);
}
