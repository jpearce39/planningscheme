import { BadgeCheck, FileText, FlaskConical, Globe2, Landmark, MessageSquareWarning, ScrollText, ShieldQuestion, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/misc";
import {
  CATEGORY_LABELS, EVIDENCE_DESCRIPTIONS, EVIDENCE_LABELS, EVIDENCE_VERIFICATION_LABELS, MODERATION_STATUS_LABELS, SCOPE_LABELS,
  type DiscussionCategory, type EvidenceClass, type ModerationStatus,
} from "@/lib/labels";

const evidenceTone = {
  official_source: "primary",
  documented_experience: "teal",
  professional_interpretation: "blue",
  unverified_report: "neutral",
} as const;
const evidenceIcon = { official_source: Landmark, documented_experience: FileText, professional_interpretation: UserRound, unverified_report: ShieldQuestion };

/** Evidence labels describe the *support* a claim has, never whether it is correct. */
export function EvidenceBadge({ value }: { value: string }) {
  const v = value as EvidenceClass;
  const Icon = evidenceIcon[v] ?? ShieldQuestion;
  return (
    <Badge tone={evidenceTone[v] ?? "neutral"} title={`${EVIDENCE_DESCRIPTIONS[v] ?? ""} This describes the support provided, not whether the claim is correct.`}>
      <Icon className="size-3" aria-hidden />
      {EVIDENCE_LABELS[v] ?? value}
    </Badge>
  );
}

export function VerificationBadge({ value }: { value: string }) {
  if (value === "not_reviewed") return null;
  const label = EVIDENCE_VERIFICATION_LABELS[value as keyof typeof EVIDENCE_VERIFICATION_LABELS] ?? value;
  return (
    <Badge tone={value === "source_confirmed" ? "success" : "warning"} title="Whether a moderator has checked the cited source exists and says what is claimed.">
      {value === "source_confirmed" ? <BadgeCheck className="size-3" aria-hidden /> : <MessageSquareWarning className="size-3" aria-hidden />}
      {label}
    </Badge>
  );
}

export function CategoryBadge({ value }: { value: string }) {
  return <Badge tone="outline">{CATEGORY_LABELS[value as DiscussionCategory] ?? value}</Badge>;
}

export function ScopeBadge({ scope, councils }: { scope: string; councils?: { name: string }[] }) {
  if (scope === "statewide") {
    return (
      <Badge tone="teal" title="Applies to the statewide provision wherever it is used">
        <Globe2 className="size-3" aria-hidden /> Statewide
      </Badge>
    );
  }
  if (scope === "decision") return <Badge tone="blue"><ScrollText className="size-3" aria-hidden /> Case law</Badge>;
  const names = councils?.map((c) => c.name.replace(/ (Shire|City|Rural City|Borough) Council$| Council$/, "")).join(", ");
  return (
    <Badge tone="warning" title={scope === "schedule" ? "Attached to a local schedule" : "Specific to the named council(s); not statewide"}>
      {SCOPE_LABELS[scope as keyof typeof SCOPE_LABELS] ?? scope}
      {names ? `: ${names}` : ""}
    </Badge>
  );
}

export function ModerationBadge({ status }: { status: string }) {
  if (status === "published") return null;
  const tone = status === "pending" ? "warning" : status === "changes_requested" ? "blue" : "danger";
  return <Badge tone={tone}>{MODERATION_STATUS_LABELS[status as ModerationStatus] ?? status}</Badge>;
}

export function SyntheticBadge({ className }: { className?: string }) {
  return (
    <Badge tone="warning" className={className} title="Synthetic test data. Not real planning law.">
      <FlaskConical className="size-3" aria-hidden /> Synthetic
    </Badge>
  );
}

export function TrustedBadge({ trust }: { trust: string }) {
  if (trust !== "trusted") return null;
  return <Badge tone="neutral" title="Trusted members publish without pre-moderation. Trust is not a legal or professional qualification.">Trusted</Badge>;
}

/** Red Dot marks a decision VCAT flags as of interest. It is not binding precedent. */
export function RedDotBadge() {
  return (
    <Badge tone="danger" title="VCAT flags Red Dot decisions as being of interest. A Red Dot decision is not binding precedent.">
      <span aria-hidden className="size-2 rounded-full bg-danger" /> Red Dot
    </Badge>
  );
}

export function DecisionVerificationBadge({ value }: { value: string }) {
  if (value === "source_checked") {
    return <Badge tone="success" title="A moderator opened the cited source and confirmed the citation and case name match."><BadgeCheck className="size-3" aria-hidden /> Source checked</Badge>;
  }
  if (value === "disputed") return <Badge tone="warning" title="A correction or dispute about this record is open.">Disputed</Badge>;
  return <Badge tone="neutral" title="No moderator has checked this record against its source yet.">Not yet source-checked</Badge>;
}
