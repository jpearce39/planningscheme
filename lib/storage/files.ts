/** File-type validation for evidence uploads (pure; unit tested). */

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

export const ALLOWED_TYPES = {
  "application/pdf": { ext: ["pdf"], label: "PDF" },
  "image/png": { ext: ["png"], label: "PNG image" },
  "image/jpeg": { ext: ["jpg", "jpeg"], label: "JPEG image" },
  "image/webp": { ext: ["webp"], label: "WebP image" },
} as const;
export type AllowedMime = keyof typeof ALLOWED_TYPES;

export function isAllowedMime(m: string): m is AllowedMime {
  return Object.prototype.hasOwnProperty.call(ALLOWED_TYPES, m);
}

const EXECUTABLE_EXT = /\.(exe|dll|bat|cmd|com|scr|msi|js|mjs|vbs|ps1|sh|jar|app|apk|html?|svg|xml|php|py)$/i;

export function validateDeclaredFile(filename: string, mime: string, size: number): string | null {
  if (!filename || filename.length > 255) return "Invalid file name.";
  if (EXECUTABLE_EXT.test(filename)) return "Executable, script and markup files are not allowed.";
  if (!isAllowedMime(mime)) return "Only PDF, PNG, JPEG and WebP files are allowed.";
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (!(ALLOWED_TYPES[mime].ext as readonly string[]).includes(ext)) return "The file extension does not match its type.";
  if (!Number.isFinite(size) || size <= 0) return "The file is empty.";
  if (size > MAX_UPLOAD_BYTES) return "Files must be 20 MB or smaller.";
  return null;
}

/** Detects the real type from magic bytes. Returns null for anything not allowed. */
export function sniffMime(head: Uint8Array): AllowedMime | null {
  const b = head;
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return "application/pdf";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

export function safeFilename(name: string) {
  return name.replace(/[^\w.\- ]+/g, "_").slice(0, 120);
}
