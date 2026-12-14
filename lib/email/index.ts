import "server-only";
import { env } from "@/lib/env";
import { withServiceDb } from "@/lib/db";

export interface EmailMessage {
  to: string;
  userId?: string | null;
  subject: string;
  body: string;
  category?: "auth" | "notification" | "system";
}

/**
 * Emails are queued in `email_outbox` and delivered by the configured
 * provider (`/api/cron/email`). Without a provider they stay queued and,
 * in development, are visible at /dev/mailbox. The local app never needs
 * email infrastructure to run.
 */
export async function enqueueEmail(msg: EmailMessage) {
  await withServiceDb((tx) => tx`
    insert into public.email_outbox (to_email, user_id, subject, body_text, category)
    values (${msg.to}, ${msg.userId ?? null}, ${msg.subject}, ${msg.body}, ${msg.category ?? "notification"})`);
  if (env().EMAIL_PROVIDER === "none" && env().NODE_ENV !== "production") {
    console.info(`[planthread:email] queued "${msg.subject}" for ${msg.to} (view at /dev/mailbox)`);
  }
}

async function sendViaResend(to: string, subject: string, text: string) {
  const e = env();
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${e.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: e.EMAIL_FROM, to, subject, text }),
  });
  if (!res.ok) throw new Error(`Resend responded ${res.status}`);
}

/** Delivers queued emails. Returns counts. No-op when no provider is configured. */
export async function deliverQueuedEmails(limit = 50) {
  const e = env();
  if (e.EMAIL_PROVIDER === "none" || !e.RESEND_API_KEY || !e.EMAIL_FROM) {
    return { sent: 0, failed: 0, skipped: true };
  }
  const batch = await withServiceDb((tx) => tx<{ id: string; toEmail: string; subject: string; bodyText: string }[]>`
    select id, to_email, subject, body_text from public.email_outbox
    where sent_at is null and attempts < 5 order by created_at limit ${limit} for update skip locked`);
  let sent = 0;
  let failed = 0;
  for (const m of batch) {
    try {
      await sendViaResend(m.toEmail, m.subject, m.bodyText);
      await withServiceDb((tx) => tx`update public.email_outbox set sent_at = now(), attempts = attempts + 1 where id = ${m.id}`);
      sent++;
    } catch (err) {
      failed++;
      await withServiceDb((tx) => tx`update public.email_outbox set attempts = attempts + 1, last_error = ${String(err)} where id = ${m.id}`);
    }
  }
  return { sent, failed, skipped: false };
}
