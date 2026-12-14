"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function AdminNav({ isAdmin, counts }: { isAdmin: boolean; counts: { moderation: number; reports: number } }) {
  const path = usePathname();
  const items = [
    { href: "/admin", label: "Overview" },
    { href: "/admin/moderation", label: "Moderation", badge: counts.moderation },
    { href: "/admin/reports", label: "Reports", badge: counts.reports },
    { href: "/admin/users", label: "Users" },
    ...(isAdmin ? [
      { href: "/admin/imports", label: "Schemes & imports" },
      { href: "/admin/case-law", label: "Case law & summaries" },
      { href: "/admin/audit", label: "Audit log" },
      { href: "/admin/system", label: "System" },
    ] : []),
  ];
  return (
    <nav aria-label="Administration" className="flex gap-1 overflow-x-auto border-b pb-px">
      {items.map((i) => {
        const active = i.href === "/admin" ? path === "/admin" : path.startsWith(i.href);
        return (
          <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined}
            className={cn("whitespace-nowrap rounded-t-md border-b-2 px-3 py-2 text-sm", active ? "border-secondary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {i.label}
            {!!i.badge && <span className="ml-1.5 rounded-full bg-danger px-1.5 text-xs text-white">{i.badge}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
