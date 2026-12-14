"use client";
import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, BookmarkCheck, Bell, BellRing, Check, Link2, Share2 } from "lucide-react";
import { toggleBookmarkAction, toggleFollowAction } from "@/app/actions/engagement";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/actions";

type State = ActionState & { active?: boolean };

export function BookmarkButton({ type, id, schemeId, initial, signedIn, label = "Bookmark", size = "sm" }: {
  type: "provision" | "contribution" | "decision"; id: string; schemeId?: string | null; initial: boolean; signedIn: boolean; label?: string; size?: "sm" | "xs";
}) {
  const [state, action, pending] = useActionState<State, FormData>(toggleBookmarkAction, { active: initial });
  const active = state.active ?? initial;
  if (!signedIn) {
    return (
      <Button asChild variant="outline" size={size}>
        <Link href="/login"><Bookmark /> {label}</Link>
      </Button>
    );
  }
  return (
    <form action={action}>
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="id" value={id} />
      {schemeId && <input type="hidden" name="schemeId" value={schemeId} />}
      <Button type="submit" variant="outline" size={size} disabled={pending} aria-pressed={active}>
        {active ? <BookmarkCheck className="text-secondary" /> : <Bookmark />}
        {active ? "Bookmarked" : label}
      </Button>
      {state.error && <span role="alert" className="sr-only">{state.error}</span>}
    </form>
  );
}

export function FollowButton({ type, id, initial, signedIn, label = "Follow", size = "sm" }: {
  type: "council" | "provision" | "contribution"; id: string; initial: boolean; signedIn: boolean; label?: string; size?: "sm" | "xs";
}) {
  const [state, action, pending] = useActionState<State, FormData>(toggleFollowAction, { active: initial });
  const active = state.active ?? initial;
  if (!signedIn) {
    return (
      <Button asChild variant="outline" size={size}>
        <Link href="/login"><Bell /> {label}</Link>
      </Button>
    );
  }
  return (
    <form action={action}>
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="outline" size={size} disabled={pending} aria-pressed={active}>
        {active ? <BellRing className="text-secondary" /> : <Bell />}
        {active ? "Following" : label}
      </Button>
      {state.error && <span role="alert" className="sr-only">{state.error}</span>}
    </form>
  );
}

/** Copies an absolute link (built from the current origin) to the clipboard. */
export function CopyLinkButton({ path, label = "Share", size = "sm", icon = "share" }: { path: string; label?: string; size?: "sm" | "xs"; icon?: "share" | "link" }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      onClick={async () => {
        const url = new URL(path, window.location.origin).toString();
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
        } catch {
          window.prompt("Copy this link", url);
        }
      }}
    >
      {copied ? <Check className="text-success" /> : icon === "share" ? <Share2 /> : <Link2 />}
      <span aria-live="polite">{copied ? "Link copied" : label}</span>
    </Button>
  );
}
