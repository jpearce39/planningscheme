import { Badge } from "@/components/ui/misc";
import { SyntheticBadge } from "@/components/community/badges";
import { CONTENT_STATUS_LABELS } from "@/lib/labels";
import type { SchemeSummary } from "@/lib/domain/schemes";

export function SchemeStatusBadges({ s }: { s: Pick<SchemeSummary, "contentStatus" | "isSynthetic" | "metadataVerified"> }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {s.isSynthetic ? (
        <SyntheticBadge />
      ) : (
        <Badge tone={s.contentStatus === "complete" ? "success" : s.contentStatus === "partial" ? "blue" : "neutral"}>
          {CONTENT_STATUS_LABELS[s.contentStatus]}
        </Badge>
      )}
      {!s.metadataVerified && !s.isSynthetic && <Badge tone="warning" title="Scheme details have not been checked against the official register">Metadata unverified</Badge>}
    </span>
  );
}
