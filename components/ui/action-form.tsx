"use client";
import { useActionState } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import type { ActionState } from "@/lib/actions";

/**
 * Generic form bound to a server action. Fields are passed as children (they can
 * be rendered on the server); status and field errors are announced accessibly.
 */
export function ActionForm({ action, children, submitLabel, pendingLabel, className, variant, size = "sm", confirm }: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children?: React.ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  className?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  confirm?: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, {});
  const fieldErrors = state.fieldErrors ? Object.entries(state.fieldErrors) : [];
  return (
    <form action={formAction} className={className ?? "space-y-3"}
      onSubmit={confirm ? (e) => { if (!window.confirm(confirm)) e.preventDefault(); } : undefined}>
      {children}
      {fieldErrors.length > 0 && (
        <ul role="alert" className="list-disc pl-5 text-xs text-danger">
          {fieldErrors.map(([k, msgs]) => <li key={k}>{k === "form" ? "" : `${k}: `}{msgs[0]}</li>)}
        </ul>
      )}
      {state.error && !fieldErrors.length && <Alert tone="danger">{state.error}</Alert>}
      {state.ok && state.message && <Alert tone="success">{state.message}</Alert>}
      <Button type="submit" variant={variant} size={size} disabled={pending}>{pending ? (pendingLabel ?? "Saving…") : submitLabel}</Button>
    </form>
  );
}
