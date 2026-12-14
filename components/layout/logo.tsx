import Link from "next/link";
import { cn } from "@/lib/utils";

/** PlanThread wordmark: a clause marker (§-like block) stitched by a thread line. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-6", className)}>
      <rect x="2" y="2" width="28" height="28" rx="6" fill="var(--primary)" />
      <path d="M9 10h14M9 16h9M9 22h12" stroke="var(--primary-foreground)" strokeWidth="2.2" strokeLinecap="round" opacity="0.9" />
      <path d="M25 7c-4 5 3 8-1 13s-9 3-11 8" fill="none" stroke="var(--secondary)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <Link href="/" className={cn("inline-flex items-center gap-2 rounded-sm font-semibold tracking-tight text-foreground", className)} aria-label="PlanThread home">
      <LogoMark />
      {!compact && (
        <span className="text-[1.02rem]">
          Plan<span className="text-secondary">Thread</span>
        </span>
      )}
    </Link>
  );
}
