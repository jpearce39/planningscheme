import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { AlertTriangle, Info, CheckCircle2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export const badgeVariants = cva("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.7rem] font-medium leading-tight border whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "bg-surface-muted text-muted-foreground border-border",
      primary: "bg-official-soft text-official border-transparent",
      teal: "bg-secondary-soft text-secondary border-transparent",
      blue: "bg-accent text-accent-foreground border-transparent",
      warning: "bg-warning-soft text-warning border-transparent",
      danger: "bg-danger-soft text-danger border-transparent",
      success: "bg-success-soft text-success border-transparent",
      outline: "bg-transparent text-foreground border-border-strong",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ className, tone, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

const alertIcons = { info: Info, warning: AlertTriangle, success: CheckCircle2, danger: XCircle };
const alertTones = {
  info: "border-accent bg-accent/40 text-accent-foreground",
  warning: "border-warning/40 bg-warning-soft text-warning",
  success: "border-success/40 bg-success-soft text-success",
  danger: "border-danger/40 bg-danger-soft text-danger",
};

export function Alert({ tone = "info", title, children, className, role }: { tone?: keyof typeof alertTones; title?: React.ReactNode; children?: React.ReactNode; className?: string; role?: string }) {
  const Icon = alertIcons[tone];
  return (
    <div role={role ?? (tone === "danger" ? "alert" : "status")} className={cn("flex gap-2.5 rounded-md border px-3 py-2.5 text-sm", alertTones[tone], className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 space-y-0.5 text-foreground">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-[0.8125rem] leading-relaxed">{children}</div>}
      </div>
    </div>
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-md border bg-surface", className)} {...props} />;
}

export function SectionHeading({ children, className, as: Tag = "h2", action }: { children: React.ReactNode; className?: string; as?: "h1" | "h2" | "h3"; action?: React.ReactNode }) {
  return (
    <div className={cn("flex items-center justify-between gap-2", className)}>
      <Tag className="text-[0.8125rem] font-semibold uppercase tracking-wide text-muted-foreground">{children}</Tag>
      {action}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-md border border-dashed px-4 py-6 text-center">
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="mt-1 text-[0.8125rem] text-muted-foreground">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded bg-surface-muted", className)} />;
}

export function PageHeader({ title, description, actions, eyebrow }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; eyebrow?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1">
        {eyebrow && <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{eyebrow}</div>}
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{title}</h1>
        {description && <div className="max-w-3xl text-sm text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, href }: { label: string; value: React.ReactNode; href?: string }) {
  const inner = (
    <>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
    </>
  );
  return href ? (
    <a href={href} className="block rounded-md border bg-surface px-3 py-2.5 hover:bg-surface-muted">{inner}</a>
  ) : (
    <div className="rounded-md border bg-surface px-3 py-2.5">{inner}</div>
  );
}
