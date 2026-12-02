// lib/google-jobs.ts
// Low-risk Google Jobs discovery. We deliberately avoid Playwright/browser
// automation here (that's reserved for module 5's high-risk tier) and instead
// use Google's public, unauthenticated RSS-style search endpoint for news/jobs
// style queries. Google does not offer a true public Jobs API, so this is a
// best-effort text scrape of plain search result HTML with a generic query
// ("<role> jobs hiring remote"), extracting title/snippet/link triples via
// regex. If Google changes markup or blocks the request, we fail soft (return
// an empty list) — this module is explicitly "stay low-risk/fast", not a
// scraping arms race.

export interface GoogleJobResult {
  title: string;
  company: string;
  location: string;
  url: string;
  description: string;
}

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

export class GoogleJobsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleJobsError";
  }
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Best-effort scrape of Google's plain web search for a job query. Returns an
 * empty array (never throws to the caller's search flow) if Google blocks /
 * changes markup — this is intentionally the "fails soft" low-risk tier.
 */
export async function fetchGoogleJobs(query: string, limit = 15): Promise<GoogleJobResult[]> {
  const searchQuery = `${query} jobs hiring`;
  const url = `https://www.google.com/search?q=${encodeURIComponent(searchQuery)}&ibp=htl;jobs&num=${limit}`;

  let html: string;
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      console.warn(`fetchGoogleJobs: Google returned HTTP ${res.status}, returning empty results`);
      return [];
    }
    html = await res.text();
  } catch (err) {
    console.warn(
      `fetchGoogleJobs: request failed, returning empty results: ${err instanceof Error ? err.message : String(err)}`
    );
    return [];
  }

  // Google's job-card markup is not stable/documented; we look for a loose
  // heuristic pattern of "<title> - <company>" link blocks. This is best-effort
  // and expected to degrade to an empty array on markup changes, by design.
  const results: GoogleJobResult[] = [];
  const linkBlockRegex = /<a[^>]+href="(\/url\?q=[^"&]+|https?:\/\/[^"]+)"[^>]*>([\s\S]{0,300}?)<\/a>/gi;
  let match: RegExpExecArray | null;
  const seen = new Set<string>();

  while ((match = linkBlockRegex.exec(html)) !== null && results.length < limit) {
    let href = match[1];
    if (href.startsWith("/url?q=")) {
      href = decodeURIComponent(href.slice("/url?q=".length));
    }
    if (!href.startsWith("http") || href.includes("google.com")) continue;

    const text = stripTags(match[2]);
    if (!text || text.length < 8) continue;
    if (seen.has(href)) continue;
    seen.add(href);

    // Heuristic split: "Title at Company" or "Title - Company".
    const splitMatch = text.match(/^(.*?)\s+(?:at|-|\|)\s+(.*)$/);
    const title = splitMatch ? splitMatch[1].trim() : text;
    const company = splitMatch ? splitMatch[2].trim() : "Unknown";

    results.push({
      title: title.slice(0, 200),
      company: company.slice(0, 200),
      location: "",
      url: href,
      description: text,
    });
  }

  return results;
}
