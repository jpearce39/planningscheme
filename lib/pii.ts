/**
 * Lightweight detection of personal information in community text.
 * This is a safeguard, not a guarantee: moderators review new users'
 * content and reports can flag anything missed.
 */
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
// Australian phone numbers: mobiles (04xx xxx xxx), landlines ((0x) xxxx xxxx), +61 forms
const PHONE_RE = /(?:\+?61[\s-]?|\(?0)[2-478]\)?[\s-]?\d{2,4}[\s-]?\d{3}[\s-]?\d{3}\b|\b04\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/;

export interface PiiFinding {
  kind: "email" | "phone";
  match: string;
}

export function detectPersonalInformation(text: string): PiiFinding[] {
  const out: PiiFinding[] = [];
  const e = EMAIL_RE.exec(text);
  if (e) out.push({ kind: "email", match: e[0] });
  const p = PHONE_RE.exec(text);
  if (p) out.push({ kind: "phone", match: p[0] });
  return out;
}

export function personalInformationMessage(findings: PiiFinding[]): string | null {
  if (!findings.length) return null;
  const kinds = [...new Set(findings.map((f) => (f.kind === "email" ? "an email address" : "a phone number")))];
  return `Your post appears to contain ${kinds.join(" and ")}. Remove personal contact details before posting.`;
}
