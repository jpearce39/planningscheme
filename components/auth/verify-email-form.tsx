"use client";
import { useActionState } from "react";
import Link from "next/link";
import { verifyEmailAction } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import type { ActionState } from "@/lib/actions";

export function VerifyEmailForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(verifyEmailAction, {});
  if (state.ok) {
    return (
      <div className="space-y-3">
        <Alert tone="success" role="status">{state.message}</Alert>
        <Button asChild className="w-full"><Link href="/dashboard">Go to your dashboard</Link></Button>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      {state.error && <Alert tone="danger" role="alert">{state.error}</Alert>}
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Verifying…" : "Confirm my email address"}</Button>
    </form>
  );
}
