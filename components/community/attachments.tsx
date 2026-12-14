"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Paperclip, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/form";
import { Alert, Badge } from "@/components/ui/misc";

export interface AttachmentView {
  id: string;
  originalFilename: string;
  detectedMimeType: string | null;
  sizeBytes: number | null;
  status: string;
  scanStatus: string;
  uploaderId: string;
}

const ACCEPT = "application/pdf,image/png,image/jpeg,image/webp";

/** Lists visible evidence files and, for the author, uploads new ones (validate → upload → verify & scan → moderation). */
export function Attachments({ items, contributionId, decisionId, canUpload, viewerId }: {
  items: AttachmentView[]; contributionId?: string; decisionId?: string; canUpload: boolean; viewerId: string | null;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [redacted, setRedacted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "danger" | "success"; text: string } | null>(null);

  async function upload() {
    const file = fileRef.current?.files?.[0];
    if (!file) return setMsg({ tone: "danger", text: "Choose a file first." });
    setBusy(true); setMsg(null);
    try {
      const begin = await fetch("/api/attachments", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, mime: file.type, size: file.size, contributionId, decisionId, redactionConfirmed: redacted }),
      });
      const b = await begin.json();
      if (!begin.ok) throw new Error(b.error ?? "Upload refused.");
      const put = await fetch(b.upload.url, { method: "PUT", headers: b.upload.headers, body: file });
      if (!put.ok) throw new Error("The file could not be uploaded.");
      const fin = await fetch(`/api/attachments/${b.id}/finalize`, { method: "POST" });
      const f = await fin.json();
      if (!fin.ok) throw new Error(f.error ?? "The file could not be verified.");
      setMsg({ tone: "success", text: "Uploaded. A moderator will review the file before it is visible to others." });
      if (fileRef.current) fileRef.current.value = "";
      setRedacted(false);
      router.refresh();
    } catch (e) {
      setMsg({ tone: "danger", text: e instanceof Error ? e.message : "Upload failed." });
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Remove this file?")) return;
    const res = await fetch(`/api/attachments/${id}`, { method: "DELETE" });
    if (res.ok) router.refresh();
    else setMsg({ tone: "danger", text: "The file could not be removed." });
  }

  if (!items.length && !canUpload) return null;
  return (
    <section aria-label="Evidence files" className="space-y-2">
      {items.length > 0 && (
        <ul className="space-y-1">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
              <FileText className="size-4 text-muted-foreground" aria-hidden />
              <a className="underline" href={`/api/attachments/${a.id}`}>{a.originalFilename}</a>
              <span className="text-xs text-muted-foreground">{a.sizeBytes ? `${Math.max(1, Math.round(a.sizeBytes / 1024))} KB` : ""}</span>
              {a.status !== "published" && <Badge tone="warning">Awaiting review</Badge>}
              {viewerId === a.uploaderId && (
                <Button variant="ghost" size="xs" onClick={() => remove(a.id)} aria-label={`Remove ${a.originalFilename}`}><Trash2 aria-hidden /></Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canUpload && (
        <details className="rounded-md border p-3">
          <summary className="cursor-pointer text-sm font-medium"><Paperclip className="mr-1 inline size-3.5" aria-hidden />Attach evidence (PDF or image, up to 20 MB)</summary>
          <div className="mt-3 space-y-2">
            <label className="block text-sm" htmlFor={`file-${contributionId ?? decisionId}`}>File</label>
            <input ref={fileRef} id={`file-${contributionId ?? decisionId}`} type="file" accept={ACCEPT} className="block text-sm" />
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={redacted} onChange={(e) => setRedacted(e.target.checked)} className="mt-0.5" />
              <span>I have removed names, addresses, signatures and other personal or confidential information.</span>
            </label>
            {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
            <Button size="sm" onClick={upload} disabled={busy || !redacted}>{busy ? "Uploading…" : "Upload"}</Button>
          </div>
        </details>
      )}
    </section>
  );
}
