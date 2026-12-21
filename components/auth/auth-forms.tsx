"use client";
import { useActionState } from "react";
import Link from "next/link";
import {
  requestPasswordResetAction, resendVerificationAction, resetPasswordAction, signInAction, signUpAction,
} from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { Alert } from "@/components/ui/misc";
import type { ActionState } from "@/lib/actions";

function FormStatus({ state }: { state: ActionState }) {
  if (state.error) return <Alert tone="danger" role="alert">{state.error}</Alert>;
  if (state.ok && state.message) return <Alert tone="success" role="status">{state.message}</Alert>;
  return null;
}

function inv(state: ActionState, key: string) {
  const e = state.fieldErrors?.[key];
  return e ? { "aria-invalid": true as const, "aria-describedby": `${key}-error` } : {};
}

export function SignInForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(signInAction, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Email" htmlFor="email" error={state.fieldErrors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required {...inv(state, "email")} />
      </Field>
      <Field label="Password" htmlFor="password" error={state.fieldErrors?.password}>
        <Input id="password" name="password" type="password" autoComplete="current-password" required {...inv(state, "password")} />
      </Field>
      <FormStatus state={state} />
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</Button>
      <p className="text-center text-sm text-muted-foreground">
        <Link className="underline" href="/forgot-password">Forgot your password?</Link>
      </p>
    </form>
  );
}

export function SignUpForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(signUpAction, {});
  if (state.ok) return <FormStatus state={state} />;
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field label="Email" htmlFor="email" hint="Kept private. Never shown on your profile." error={state.fieldErrors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={state.values?.email} {...inv(state, "email")} />
      </Field>
      <Field label="Username" htmlFor="username" hint="3–30 lowercase letters, numbers or underscores. Shown publicly." error={state.fieldErrors?.username}>
        <Input id="username" name="username" autoComplete="username" required pattern="[a-z0-9_]{3,30}" defaultValue={state.values?.username} {...inv(state, "username")} />
      </Field>
      <Field label="Display name" htmlFor="displayName" error={state.fieldErrors?.displayName}>
        <Input id="displayName" name="displayName" autoComplete="nickname" required maxLength={80} defaultValue={state.values?.displayName} {...inv(state, "displayName")} />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 10 characters, including a letter and a number." error={state.fieldErrors?.password}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} {...inv(state, "password")} />
      </Field>
      {/* Honeypot: visually hidden and skipped by assistive technology. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
        <label>Website <input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <div className="space-y-1">
        <label className="flex items-start gap-2 text-sm">
          <Checkbox name="acceptTerms" required defaultChecked={!!state.values?.acceptTerms} className="mt-0.5" aria-describedby={state.fieldErrors?.acceptTerms ? "acceptTerms-error" : undefined} />
          <span>
            I have read the <Link className="underline" href="/guidelines">community guidelines</Link>, the{" "}
            <Link className="underline" href="/legal">disclaimer</Link> and the <Link className="underline" href="/privacy">privacy notice</Link>.
          </span>
        </label>
        {state.fieldErrors?.acceptTerms && <p id="acceptTerms-error" role="alert" className="text-xs text-danger">{state.fieldErrors.acceptTerms[0]}</p>}
      </div>
      <FormStatus state={state} />
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Creating account…" : "Create account"}</Button>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(requestPasswordResetAction, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <Field label="Email" htmlFor="email" error={state.fieldErrors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required {...inv(state, "email")} />
      </Field>
      <FormStatus state={state} />
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Sending…" : "Send reset link"}</Button>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token?: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(resetPasswordAction, {});
  if (state.ok) {
    return (
      <div className="space-y-3">
        <FormStatus state={state} />
        <Button asChild className="w-full"><Link href="/login">Sign in</Link></Button>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="token" value={token ?? ""} />
      <Field label="New password" htmlFor="password" hint="At least 10 characters, including a letter and a number." error={state.fieldErrors?.password}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} {...inv(state, "password")} />
      </Field>
      <Field label="Confirm new password" htmlFor="confirm" error={state.fieldErrors?.confirm}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required {...inv(state, "confirm")} />
      </Field>
      <FormStatus state={state} />
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Saving…" : "Set new password"}</Button>
    </form>
  );
}

export function ResendVerificationForm({ email }: { email?: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(resendVerificationAction, {});
  return (
    <form action={action} className="space-y-3" noValidate>
      <Field label="Email" htmlFor="resend-email">
        <Input id="resend-email" name="email" type="email" autoComplete="email" defaultValue={email} required />
      </Field>
      <FormStatus state={state} />
      <Button type="submit" variant="outline" disabled={pending}>{pending ? "Sending…" : "Resend verification email"}</Button>
    </form>
  );
}
