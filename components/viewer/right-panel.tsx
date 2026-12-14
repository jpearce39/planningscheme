import Link from "next/link";
import { ArrowLeft, CheckCircle2, CircleDot, Gavel, History, MessageCircleQuestion, MessagesSquare, Activity } from "lucide-react";
import type { CurrentUser } from "@/lib/auth";
import { contributionBlocker } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { getDiscussion, listProvisionDiscussions, listReplies, PAGE_SIZE } from "@/lib/domain/discussions";
import { decisionsForProvision } from "@/lib/domain/decisions";
import { listQuestions } from "@/lib/domain/questions";
import { isBookmarked, isFollowing } from "@/lib/domain/engagement";
import type { VersionListItem } from "@/lib/domain/provisions";
import { parseDiscussionFilters } from "@/lib/validation/community";
import { DiscussionCard } from "@/components/community/discussion-card";
import { ThreadView } from "@/components/community/thread-view";
import { listAttachments } from "@/lib/domain/attachments";
import { Pagination } from "@/components/community/pagination";
import { EmptyState } from "@/components/ui/misc";
import { Badge } from "@/components/ui/misc";
import { FiltersBar } from "./filters-bar";
import { NewDiscussionButton, NewQuestionButton } from "./new-buttons";
import type { DiscussionTarget } from "@/components/community/discussion-form";
import { formatDate, relativeTime, pluralise } from "@/lib/utils";
import { cn } from "@/lib/utils";

export type RightTab = "discussions" | "caselaw" | "questions" | "activity";

export interface RightPanelProps {
  basePath: string;
  searchParams: Record<string, string | undefined>;
  viewer: CurrentUser | null;
  provisionId: string;
  scheme: { id: string; slug: string; councilId: string | null; councilName: string | null } | null;
  councils: { id: string; slug: string; name: string }[];
  target: DiscussionTarget;
  versions: VersionListItem[];
}

function tabHref(basePath: string, sp: Record<string, string | undefined>, tab: RightTab) {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (v && !["tab", "thread", "page", "anno"].includes(k)) next.set(k, v);
  if (tab !== "discussions") next.set("tab", tab);
  const qs = next.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export async function RightPanel(p: RightPanelProps) {
  const sp = p.searchParams;
  const tab = (["discussions", "caselaw", "questions", "activity"].includes(sp.tab ?? "") ? sp.tab : "discussions") as RightTab;
  const thread = sp.thread;
  const userId = p.viewer?.id ?? null;

  const tabs: { id: RightTab; label: string; icon: typeof MessagesSquare }[] = [
    { id: "discussions", label: "Discussions", icon: MessagesSquare },
    { id: "caselaw", label: "Case law", icon: Gavel },
    { id: "questions", label: "Questions", icon: MessageCircleQuestion },
    { id: "activity", label: "Activity", icon: Activity },
  ];

  let body: React.ReactNode;
  if (thread) {
    const data = await withUserDb(userId, async (tx) => {
      const d = await getDiscussion(tx, thread, userId);
      if (!d) return null;
      return {
        d,
        replies: await listReplies(tx, d.id, userId),
      attachments: await listAttachments(tx, { contributionId: d.id }),
        bookmarked: userId ? await isBookmarked(tx, userId, { type: "contribution", contributionId: d.id }) : false,
        following: userId ? await isFollowing(tx, userId, { type: "contribution", contributionId: d.id }) : false,
      };
    }).catch(() => null);
    body = (
      <div className="space-y-3 p-3">
        <Link href={tabHref(p.basePath, sp, "discussions")} scroll={false} className="inline-flex items-center gap-1 text-xs text-accent-foreground hover:underline">
          <ArrowLeft className="size-3.5" /> All discussions
        </Link>
        {data ? (
          <>
            <ThreadView d={data.d} replies={data.replies} viewer={p.viewer} bookmarked={data.bookmarked} following={data.following} attachments={data.attachments} provisionHref={null} />
            <Link href={`/discussions/${data.d.id}`} className="block text-xs text-accent-foreground hover:underline">Open as a full page</Link>
          </>
        ) : (
          <EmptyState title="Discussion not found">It may have been removed or is awaiting moderation.</EmptyState>
        )}
      </div>
    );
  } else if (tab === "discussions") {
    const filters = parseDiscussionFilters({ ...sp, version: sp.dversion });
    const res = await withUserDb(userId, (tx) =>
      listProvisionDiscussions(tx, { provisionId: p.provisionId, scheme: p.scheme ? { id: p.scheme.id, councilId: p.scheme.councilId } : null, userId }, filters));
    const statewide = res.items.filter((d) => d.scope === "statewide");
    const local = res.items.filter((d) => d.scope !== "statewide");
    const grouped = filters.sort === "useful" && filters.scope === "all" && p.scheme;
    body = (
      <div className="space-y-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{pluralise(res.total, "discussion")}</p>
          <NewDiscussionButton target={p.target} signedIn={!!p.viewer} blocker={contributionBlocker(p.viewer)} />
        </div>
        <FiltersBar councils={p.councils} currentCouncilName={p.scheme?.councilName ?? null} />
        {res.items.length === 0 ? (
          <EmptyState title="No discussions match">
            {filters.council === "current" && p.scheme ? "Try “All councils” to see experience from elsewhere, or start the first discussion." : "Start the first discussion on this provision."}
          </EmptyState>
        ) : grouped ? (
          <>
            {statewide.length > 0 && (
              <section aria-labelledby="sw-h" className="space-y-2">
                <h3 id="sw-h" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Statewide: applies in every scheme using this provision</h3>
                {statewide.map((d) => <DiscussionCard key={d.id} d={d} viewerId={userId} href={threadHref(p.basePath, sp, d.id)} />)}
              </section>
            )}
            {local.length > 0 && (
              <section aria-labelledby="lc-h" className="space-y-2">
                <h3 id="lc-h" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {filters.council === "current" ? `Specific to ${p.scheme?.councilName ?? "this council"}` : "Council and schedule specific"}
                </h3>
                {local.map((d) => <DiscussionCard key={d.id} d={d} viewerId={userId} href={threadHref(p.basePath, sp, d.id)} />)}
              </section>
            )}
          </>
        ) : (
          <div className="space-y-2">{res.items.map((d) => <DiscussionCard key={d.id} d={d} viewerId={userId} href={threadHref(p.basePath, sp, d.id)} />)}</div>
        )}
        <Pagination page={res.page} total={res.total} pageSize={PAGE_SIZE} basePath={p.basePath} params={sp} />
      </div>
    );
  } else if (tab === "caselaw") {
    const mode = sp.council === "all" ? "all" : "current";
    const decisions = await withUserDb(userId, (tx) => decisionsForProvision(tx, p.provisionId, p.scheme?.councilId ?? null, mode));
    body = (
      <div className="space-y-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{pluralise(decisions.length, "linked decision")}</p>
          <Link href={`/decisions/new?provision=${p.provisionId}`} className="text-xs font-medium text-accent-foreground hover:underline">Submit a decision</Link>
        </div>
        {p.scheme && <FiltersBar councils={[]} currentCouncilName={p.scheme.councilName} show={["council"]} />}
        <p className="text-xs text-muted-foreground">Decisions turn on their facts. A Red Dot decision is of interest; it is not binding precedent.</p>
        {decisions.length === 0 ? (
          <EmptyState title="No decisions linked yet">Members can submit VCAT decisions and link them to this provision.</EmptyState>
        ) : (
          <ul className="space-y-2">
            {decisions.map((d) => (
              <li key={d.id} className="rounded-md border bg-surface p-3">
                <Link href={`/decisions/${d.id}`} className="text-sm font-semibold hover:underline">{d.caseName}</Link>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="font-mono">{d.neutralCitation}</span>
                  {d.decisionDate && <span>{formatDate(d.decisionDate)}</span>}
                  {d.isRedDot && <Badge tone="danger">Red Dot</Badge>}
                  <Badge tone={d.verificationStatus === "source_checked" ? "success" : "neutral"}>{d.verificationStatus === "source_checked" ? "Source checked" : "Unverified"}</Badge>
                  {d.isSynthetic && <Badge tone="warning">Synthetic</Badge>}
                </div>
                {d.councils.length > 0 && <p className="mt-1 text-xs">Councils: {d.councils.map((c) => c.name).join(", ")}</p>}
                {d.linkNote && <p className="mt-1 text-xs text-muted-foreground">Relevance: {d.linkNote}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  } else if (tab === "questions") {
    const page = Math.max(1, Number(sp.page) || 1);
    const qs = await withUserDb(userId, (tx) => listQuestions(tx, { provisionId: p.provisionId, councilId: p.scheme?.councilId ?? null, councilMode: sp.council === "all" ? "all" : "current", userId, page }));
    body = (
      <div className="space-y-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{pluralise(qs[0]?.totalCount ?? 0, "question")}</p>
          <NewQuestionButton target={p.target} signedIn={!!p.viewer} blocker={contributionBlocker(p.viewer)} />
        </div>
        {p.scheme && <FiltersBar councils={[]} currentCouncilName={p.scheme.councilName} show={["council"]} />}
        {qs.length === 0 ? (
          <EmptyState title="No questions yet">Ask how this provision is applied in practice.</EmptyState>
        ) : (
          <ul className="space-y-2">
            {qs.map((q) => (
              <li key={q.id} className="rounded-md border bg-surface p-3">
                <div className="flex items-start gap-2">
                  {q.acceptedAnswerId ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Has an accepted answer" /> : <CircleDot className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Open question" />}
                  <div className="min-w-0">
                    <Link href={`/questions/${q.id}`} className="text-sm font-semibold hover:underline">{q.title}</Link>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {pluralise(q.childCount, "answer")} · {q.voteScore} votes · {relativeTime(q.createdAt)}{q.councilName ? ` · ${q.councilName}` : ""}
                      {q.status !== "published" && " · awaiting moderation"}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pagination page={page} total={qs[0]?.totalCount ?? 0} pageSize={20} basePath={p.basePath} params={sp} />
      </div>
    );
  } else {
    const recent = await withUserDb(userId, (tx) =>
      listProvisionDiscussions(tx, { provisionId: p.provisionId, scheme: p.scheme ? { id: p.scheme.id, councilId: p.scheme.councilId } : null, userId },
        parseDiscussionFilters({ sort: "newest", council: "all" })));
    const events = [
      ...recent.items.slice(0, 15).map((d) => ({ at: new Date(d.createdAt), node: (
        <span>New {d.scope === "statewide" ? "statewide" : "council"} discussion: <Link className="font-medium hover:underline" href={threadHref(p.basePath, sp, d.id)}>{d.title}</Link></span>
      ) })),
      ...p.versions.filter((v) => v.publishedAt).map((v) => ({ at: new Date(v.publishedAt!), node: (
        <span><History className="mr-1 inline size-3.5" aria-hidden />Version {v.versionLabel} published{v.amendmentCode ? ` (${v.amendmentCode})` : ""}</span>
      ) })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 25);
    body = (
      <div className="p-3">
        {events.length === 0 ? <EmptyState title="No activity yet" /> : (
          <ol className="space-y-2.5 border-l pl-3">
            {events.map((e, i) => (
              <li key={i} className="text-[0.8125rem]">
                <time className="block text-xs text-muted-foreground" dateTime={e.at.toISOString()}>{formatDate(e.at)}</time>
                {e.node}
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <nav aria-label="Panel sections" className="sticky top-0 z-10 flex border-b bg-surface">
        {tabs.map((t) => {
          const active = !thread && tab === t.id;
          return (
            <Link
              key={t.id}
              href={tabHref(p.basePath, sp, t.id)}
              scroll={false}
              aria-current={active ? "page" : undefined}
              className={cn("flex flex-1 items-center justify-center gap-1 border-b-2 px-1 py-2 text-xs font-medium", active ? "border-secondary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
            >
              <t.icon className="size-3.5" aria-hidden /> {t.label}
            </Link>
          );
        })}
      </nav>
      {body}
    </div>
  );
}

function threadHref(basePath: string, sp: Record<string, string | undefined>, id: string) {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (v && !["thread", "anno"].includes(k)) next.set(k, v);
  next.set("thread", id);
  return `${basePath}?${next.toString()}`;
}
