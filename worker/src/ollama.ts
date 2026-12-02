// ollama.ts
//
// Thin client for the local Ollama instance (100% free, no API key, per
// ARCHITECTURE.md's tech stack table). Used in two places:
//   1. linkedin.ts: extracting an HR contact name/role from a hiring post's free text
//      when the regex-only pass finds an email but can't confidently pull a name/role.
//   2. linkedin.ts / naukri.ts: answering an Easy Apply / Quick Apply screening
//      question that isn't covered by CandidateProfile's structured fields, by asking
//      the model to answer grounded in the resume text + profile.
//
// Ollama being unreachable (not running, model not pulled) must NEVER crash a run --
// every caller treats a null/failed response as "I don't know", and the apply flow
// falls back to answersJson marking that question needs_input rather than guessing
// blindly on a screening question that could tank an application.
import "dotenv/config";

const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "qwen2.5:7b";

let availabilityCache: { checkedAt: number; available: boolean } | null = null;
const AVAILABILITY_TTL_MS = 60_000;

/** Cheap liveness check, cached briefly so we don't ping Ollama on every call. */
export async function isOllamaAvailable(): Promise<boolean> {
  if (availabilityCache && Date.now() - availabilityCache.checkedAt < AVAILABILITY_TTL_MS) {
    return availabilityCache.available;
  }

  try {
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const available = res.ok;
    availabilityCache = { checkedAt: Date.now(), available };
    return available;
  } catch {
    availabilityCache = { checkedAt: Date.now(), available: false };
    return false;
  }
}

/**
 * Sends a single-shot prompt to the local Ollama model and returns the raw text
 * response, or null if Ollama is unavailable or the request fails/times out. Never
 * throws -- callers always get a value they can safely fall back on.
 */
export async function askOllama(
  prompt: string,
  opts: { system?: string; timeoutMs?: number } = {},
): Promise<string | null> {
  const { system, timeoutMs = 30_000 } = opts;

  if (!(await isOllamaAvailable())) {
    console.warn("[ollama] not reachable; caller should fall back to a non-AI path.");
    return null;
  }

  try {
    const res = await fetch(`${OLLAMA_URL}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt,
        system,
        stream: false,
        options: { temperature: 0.2 },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      console.warn(`[ollama] request failed with status ${res.status}`);
      return null;
    }

    const data = (await res.json()) as { response?: string };
    return data.response?.trim() ?? null;
  } catch (err) {
    console.warn("[ollama] request threw:", err);
    return null;
  }
}

export interface ExtractedHrContact {
  name: string | null;
  role: string | null;
  confidence: number; // 0-100, matches HRContact.confidence
}

/**
 * Given a LinkedIn post's free text (already known, via regex, to contain an email),
 * asks Ollama to pull out the poster's name and role/title if present. Falls back to
 * an all-null, low-confidence result if Ollama is unavailable -- the caller still has
 * the email from the regex pass, which is the part that actually matters for
 * HRContact.email (a required field); name/role are nice-to-have enrichment.
 */
export async function extractHrContactFromPost(postText: string): Promise<ExtractedHrContact> {
  const fallback: ExtractedHrContact = { name: null, role: null, confidence: 30 };

  const prompt = `You are extracting a hiring contact's name and job title from a LinkedIn post. The post is pasted below between triple quotes. Respond with STRICT JSON only, no other text, in this exact shape: {"name": string|null, "role": string|null}. If you cannot confidently determine a field, use null.

"""
${postText.slice(0, 3000)}
"""`;

  const response = await askOllama(prompt, {
    system: "You extract structured data from text and respond with strict JSON only.",
  });

  if (!response) return fallback;

  try {
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return fallback;
    const parsed = JSON.parse(jsonMatch[0]) as { name?: string | null; role?: string | null };
    return {
      name: parsed.name ?? null,
      role: parsed.role ?? null,
      confidence: parsed.name ? 65 : 30,
    };
  } catch (err) {
    console.warn("[ollama] failed to parse HR-contact extraction JSON:", err);
    return fallback;
  }
}

export interface ScreeningAnswerContext {
  question: string;
  resumeText: string;
  candidateProfileJson: string; // JSON.stringify(CandidateProfile row)
}

/**
 * Answers an Easy Apply / Quick Apply screening question that isn't covered by a
 * structured CandidateProfile field, grounded in the resume text + profile JSON.
 * Returns null if Ollama is unavailable or declines to answer confidently -- the
 * apply flow must treat a null answer as needs_input, never as "leave it blank" or
 * "guess."
 */
export async function answerScreeningQuestion(ctx: ScreeningAnswerContext): Promise<string | null> {
  const prompt = `You are helping a job candidate answer a screening question on a job application, based ONLY on their resume and profile data below. Answer concisely (a short phrase or number, matching what the question expects) and truthfully based on the provided data. If the data does not contain enough information to answer truthfully, respond with exactly: UNKNOWN

Candidate profile (JSON):
${ctx.candidateProfileJson}

Resume text:
"""
${ctx.resumeText.slice(0, 4000)}
"""

Screening question: ${ctx.question}

Answer:`;

  const response = await askOllama(prompt, {
    system:
      "You answer job application screening questions truthfully and concisely based only on provided candidate data. Never invent facts.",
  });

  if (!response) return null;
  const trimmed = response.trim();
  if (!trimmed || /^unknown$/i.test(trimmed)) return null;
  return trimmed;
}
