import "server-only";
import { env } from "@/lib/env";

export type ScanResult = { status: "clean" } | { status: "infected"; signature?: string } | { status: "error"; message: string } | { status: "not_configured" };

/**
 * Malware scanning integration point.
 *  - none: returns not_configured; files then require explicit moderator
 *    review before publication (they are never auto-published anyway).
 *  - clamav-http: POSTs bytes to CLAMAV_SCAN_URL (e.g. a clamav-rest
 *    sidecar) expecting {"infected": boolean, "signature"?: string}.
 */
export async function scanFile(data: Buffer, filename: string): Promise<ScanResult> {
  const e = env();
  if (e.MALWARE_SCANNER === "none" || !e.CLAMAV_SCAN_URL) return { status: "not_configured" };
  try {
    const res = await fetch(e.CLAMAV_SCAN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(filename) },
      body: new Uint8Array(data),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return { status: "error", message: `scanner responded ${res.status}` };
    const body = (await res.json()) as { infected?: boolean; signature?: string };
    return body.infected ? { status: "infected", signature: body.signature } : { status: "clean" };
  } catch (err) {
    return { status: "error", message: String(err) };
  }
}
