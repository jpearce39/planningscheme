/**
 * Polite HTTP client for ingestion: identifies itself, honours robots.txt,
 * enforces a minimum interval between requests per host, times out, and
 * retries transient failures with exponential backoff. It never attempts to
 * bypass access controls: 401/403/429 responses stop the run.
 */

const lastRequestAt = new Map<string, number>();
const robotsCache = new Map<string, { disallow: string[]; fetchedAt: number }>();

export class SourceAccessError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function parseRobots(txt: string, userAgent: string): string[] {
  const lines = txt.split(/\r?\n/).map((l) => l.replace(/#.*/, "").trim());
  const groups: { agents: string[]; disallow: string[] }[] = [];
  let current: { agents: string[]; disallow: string[] } | null = null;
  for (const line of lines) {
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (key === "user-agent") {
      if (!current || current.disallow.length) {
        current = { agents: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else if (key === "disallow" && current) {
      if (value) current.disallow.push(value);
    }
  }
  const ua = userAgent.toLowerCase();
  const specific = groups.find((g) => g.agents.some((a) => a !== "*" && ua.includes(a)));
  const any = groups.find((g) => g.agents.includes("*"));
  return (specific ?? any)?.disallow ?? [];
}

export function isAllowedByRobots(pathname: string, disallow: string[]) {
  return !disallow.some((rule) => pathname.startsWith(rule));
}

async function robotsFor(url: URL, userAgent: string): Promise<string[]> {
  const cached = robotsCache.get(url.origin);
  if (cached && Date.now() - cached.fetchedAt < 3600_000) return cached.disallow;
  try {
    const res = await fetch(`${url.origin}/robots.txt`, { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(15_000) });
    const disallow = res.ok ? parseRobots(await res.text(), userAgent) : [];
    robotsCache.set(url.origin, { disallow, fetchedAt: Date.now() });
    return disallow;
  } catch {
    // If robots.txt cannot be fetched, be conservative and continue only for the
    // explicitly configured URL; rate limits still apply.
    return [];
  }
}

export async function politeFetch(
  rawUrl: string,
  opts: { userAgent: string; minIntervalMs: number; retries?: number; accept?: string },
): Promise<Response> {
  const url = new URL(rawUrl);
  if (url.protocol !== "https:") throw new SourceAccessError("Only https sources are allowed");
  const disallow = await robotsFor(url, opts.userAgent);
  if (!isAllowedByRobots(url.pathname, disallow)) {
    throw new SourceAccessError(`robots.txt disallows ${url.pathname}`);
  }
  const retries = opts.retries ?? 3;
  for (let attempt = 0; ; attempt++) {
    const last = lastRequestAt.get(url.host) ?? 0;
    const wait = last + opts.minIntervalMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt.set(url.host, Date.now());
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": opts.userAgent, Accept: opts.accept ?? "text/html,application/json;q=0.9,*/*;q=0.5" },
        redirect: "follow",
        signal: AbortSignal.timeout(30_000),
      });
      if (res.status === 401 || res.status === 403) throw new SourceAccessError(`Access denied by source (${res.status}); not retrying`, res.status);
      if (res.status === 429) throw new SourceAccessError("Source rate limit reached (429); stopping", 429);
      if (res.status >= 500 && attempt < retries) {
        await sleep(2 ** attempt * 1000);
        continue;
      }
      if (!res.ok) throw new SourceAccessError(`Source responded ${res.status}`, res.status);
      return res;
    } catch (err) {
      if (err instanceof SourceAccessError) throw err;
      if (attempt >= retries) throw new SourceAccessError(`Network error after ${retries + 1} attempts: ${String(err)}`);
      await sleep(2 ** attempt * 1000);
    }
  }
}
