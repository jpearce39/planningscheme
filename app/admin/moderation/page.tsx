import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { withServiceDb } from "@/lib/db";
import * as mod from "@/lib/domain/moderation";
import {
  confirmEvidenceAction, moderateAttachmentAction, moderateContributionAction, moderateDecisionAction, resolveCorrectionAction, reviewProfessionalAction,
} from "@/app/actions/admin";
import { EVIDENCE_LABELS, PROFESSION_LABELS, type EvidenceClass, type Profession } from "@/lib/labels";
import { formatDateTime, truncate } from "@/lib/utils";
import { Badge, Card, EmptyState } from "@/components/ui/misc";
import { ModerationControl } from "@/components/admin/decision-controls";

export const metadata: Metadata = { title: "Moderation" };

function Section({ id, title, count, children }: { id: string; title: string; count: number; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20 space-y-3">
      <h2 id={`${id}-h`} className="font-semibold">{title} <span className="text-muted-foreground">({count})</span></h2>
      {count === 0 ? <EmptyState title="Queue is empty" /> : children}
    </section>
  );
}

export default async function ModerationPage() {
  await requireRole("moderator");
  const [contribs, evidence, files, decisions, corrections, professionals] = await withServiceDb((tx) => Promise.all([
    mod.pendingContributions(tx), mod.evidenceAwaitingReview(tx), mod.pendingAttachments(tx), mod.pendingDecisions(tx), mod.pendingCorrections(tx), mod.pendingProfessionalReviews(tx),
  ]));
  return (
    <div className="space-y-10">
      <Section id="contributions" title="Contributions awaiting review" count={contribs.length}>
        <ul className="space-y-3">
          {contribs.map((c) => (
            <li key={c.id}>
              <Card className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <Badge tone="outline">{c.kind}</Badge> by @{c.authorUsername} ({c.authorTrust}) · {formatDateTime(c.createdAt)}
                  {c.context && <> · {c.context}</>}
                  {c.attachmentCount > 0 && <Badge tone="warning">{c.attachmentCount} file(s)</Badge>}
                </div>
                {c.title && <p className="font-medium">{c.title}</p>}
                <p className="whitespace-pre-wrap text-sm">{truncate(c.body, 1200)}</p>
                {c.link && <Link className="text-xs underline" href={c.link}>Open in context</Link>}
                <ModerationControl action={moderateContributionAction} id={c.id}
                  options={[["approve", "Approve and publish"], ["request_changes", "Request changes"], ["reject", "Reject"], ["remove", "Remove"]]} />
              </Card>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="evidence" title="Evidence claims to check" count={evidence.length}>
        <p className="text-sm text-muted-foreground">Confirming means you opened the cited source and it says what the discussion claims. It does not endorse the interpretation.</p>
        <ul className="space-y-3">
          {evidence.map((e) => (
            <li key={e.id}>
              <Card className="space-y-2 p-4">
                <Link className="font-medium hover:underline" href={`/discussions/${e.id}`}>{e.title}</Link>
                <p className="text-xs text-muted-foreground">{EVIDENCE_LABELS[e.evidenceClass as EvidenceClass]} · {e.linkCount} link(s) · {formatDateTime(e.createdAt)}</p>
                {e.evidenceNote && <p className="text-sm">{e.evidenceNote}</p>}
                <ModerationControl action={confirmEvidenceAction} id={e.id} field="result" reasonLabel="What did you check? (required to confirm)"
                  options={[["source_confirmed", "Source confirmed"], ["unable_to_confirm", "Unable to confirm"]]} />
              </Card>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="files" title="Uploaded files in quarantine" count={files.length}>
        <ul className="space-y-3">
          {files.map((f) => (
            <li key={f.id}>
              <Card className="space-y-2 p-4">
                <p className="font-medium">{f.originalFilename}</p>
                <p className="text-xs text-muted-foreground">
                  {f.detectedMimeType ?? "unknown type"} · {f.sizeBytes ? `${Math.round(f.sizeBytes / 1024)} KB` : "?"} · scan: {f.scanStatus} · by @{f.uploaderUsername} ·
                  redaction {f.redactionConfirmed ? "confirmed by uploader" : "not confirmed"}
                </p>
                <a className="text-xs underline" href={`/api/attachments/${f.id}`} target="_blank" rel="noopener noreferrer">Review file (moderator link)</a>
                <ModerationControl action={moderateAttachmentAction} id={f.id} options={[["approve", "Release file"], ["reject", "Reject file"]]} />
              </Card>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="decisions" title="Decisions to review or source-check" count={decisions.length}>
        <p className="text-sm text-muted-foreground">Mark “source checked” only after opening the source and confirming the case name and citation match.</p>
        <ul className="space-y-3">
          {decisions.map((d) => (
            <li key={d.id}>
              <Card className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-1.5"><Badge tone="outline">{d.status}</Badge><Badge tone="outline">{d.verificationStatus}</Badge>
                  {d.duplicates > 0 && <Badge tone="warning">{d.duplicates} similar name(s)</Badge>}</div>
                <Link className="font-medium hover:underline" href={`/decisions/${d.id}`}>{d.caseName}</Link>
                <p className="text-xs text-muted-foreground">{d.neutralCitation} · submitted by @{d.submittedBy ?? "unknown"} · {formatDateTime(d.createdAt)}</p>
                <div className="flex flex-wrap gap-3 text-xs">
                  {d.officialSourceUrl && <a className="inline-flex items-center gap-1 underline" href={d.officialSourceUrl} target="_blank" rel="noopener noreferrer">Official source <ExternalLink className="size-3" aria-hidden /></a>}
                  {d.alternativeSourceUrl && <a className="inline-flex items-center gap-1 underline" href={d.alternativeSourceUrl} target="_blank" rel="noopener noreferrer">Alternative source <ExternalLink className="size-3" aria-hidden /></a>}
                </div>
                <ModerationControl action={moderateDecisionAction} id={d.id}
                  options={d.status === "pending"
                    ? [["approve", "Publish (unverified)"], ["verify", "Publish and mark source checked"], ["reject", "Reject"]]
                    : [["verify", "Mark source checked"], ["dispute", "Mark disputed"], ["remove", "Remove"]]} />
              </Card>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="corrections" title="Suggested corrections" count={corrections.length}>
        <ul className="space-y-3">
          {corrections.map((c) => (
            <li key={c.id}>
              <Card className="space-y-2 p-4">
                <Link className="font-medium hover:underline" href={`/decisions/${c.decisionId}`}>{c.caseName}</Link>
                <p className="text-xs text-muted-foreground">Field: {c.field} · by @{c.suggestedBy} · {formatDateTime(c.createdAt)}</p>
                <p className="whitespace-pre-wrap text-sm">{c.suggestion}</p>
                <ModerationControl action={resolveCorrectionAction} id={c.id} field="outcome" options={[["approved", "Accept (edit the record accordingly)"], ["rejected", "Reject"]]} />
              </Card>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="professionals" title="Professional verification requests" count={professionals.length}>
        <ul className="space-y-3">
          {professionals.map((p) => (
            <li key={p.id}>
              <Card className="space-y-2 p-4">
                <p className="font-medium">@{p.username}: {PROFESSION_LABELS[p.profession as Profession] ?? p.profession}</p>
                <p className="whitespace-pre-wrap text-sm">{p.evidenceNote}</p>
                <ModerationControl action={reviewProfessionalAction} id={p.id} field="outcome" options={[["approved", "Approve"], ["rejected", "Reject"]]} />
              </Card>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
