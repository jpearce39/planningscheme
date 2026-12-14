import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { env } from "@/lib/env";
import { withServiceDb } from "@/lib/db";
import { PageHeader, EmptyState, Card, Alert } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Development mailbox", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Development only: shows queued emails so local sign-up and password reset can be completed without an email provider. */
export default async function DevMailboxPage() {
  const e = env();
  if (e.NODE_ENV === "production" || e.EMAIL_PROVIDER !== "none") notFound();
  const mails = await withServiceDb((tx) => tx<{ id: string; toEmail: string; subject: string; bodyText: string; createdAt: Date }[]>`
    select id, to_email, subject, body_text, created_at from public.email_outbox order by created_at desc limit 50`);
  const site = e.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <PageHeader title="Development mailbox" description="Emails queued by this local instance. This page does not exist in production or when an email provider is configured." />
      <Alert tone="warning" className="mt-4">Development tool. Contains email addresses of local test accounts.</Alert>
      <div className="mt-6 space-y-4">
        {mails.length === 0 && <EmptyState title="No emails queued yet" />}
        {mails.map((m) => (
          <Card key={m.id} className="p-4" data-testid="mail">
            <div className="text-xs text-muted-foreground">To {m.toEmail} · {m.createdAt.toLocaleString("en-AU")}</div>
            <h2 className="mt-1 font-medium">{m.subject}</h2>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm">
              {m.bodyText.split(/(\s+)/).map((part, i) =>
                part.startsWith(`${site}/`) ? <a key={i} className="text-secondary underline" href={part.slice(site.length)}>{part}</a> : part)}
            </p>
          </Card>
        ))}
      </div>
    </div>
  );
}
