import Link from "next/link";
import type { DecisionListItem } from "@/lib/domain/decisions";
import { Card } from "@/components/ui/misc";
import { DecisionVerificationBadge, ModerationBadge, RedDotBadge, SyntheticBadge } from "@/components/community/badges";
import { TRIBUNAL_LABELS } from "@/lib/citations";
import { formatDate } from "@/lib/utils";

export function DecisionCard({ d, note }: { d: Omit<DecisionListItem, "totalCount">; note?: string | null }) {
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        {d.isSynthetic && <SyntheticBadge />}
        {d.isRedDot && <RedDotBadge />}
        <DecisionVerificationBadge value={d.verificationStatus} />
        {d.status !== "published" && <ModerationBadge status={d.status} />}
      </div>
      <h3 className="mt-1.5 font-medium leading-snug"><Link className="hover:underline" href={`/decisions/${d.id}`}>{d.caseName}</Link></h3>
      <p className="text-sm text-muted-foreground">
        {d.neutralCitation} · {TRIBUNAL_LABELS[d.tribunal as keyof typeof TRIBUNAL_LABELS] ?? d.tribunal}{d.decisionDate ? ` · ${formatDate(d.decisionDate)}` : ""}
      </p>
      {d.summaryExcerpt && <p className="mt-2 line-clamp-2 text-sm">{d.summaryExcerpt}</p>}
      {note && <p className="mt-1 text-xs text-muted-foreground">Link note: {note}</p>}
      {(d.provisions.length > 0 || d.councils.length > 0) && (
        <p className="mt-2 text-xs text-muted-foreground">
          {d.provisions.length > 0 && <>Provisions: {d.provisions.map((p) => p.clauseNumber ?? p.title).join(", ")}</>}
          {d.provisions.length > 0 && d.councils.length > 0 && " · "}
          {d.councils.length > 0 && <>Councils: {d.councils.map((c) => c.name).join(", ")}</>}
        </p>
      )}
    </Card>
  );
}
