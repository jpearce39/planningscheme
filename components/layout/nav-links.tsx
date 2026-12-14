"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { Dialog, DialogTrigger, SheetContent, DialogClose } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export const PRIMARY_NAV = [
  { href: "/schemes", label: "Planning schemes" },
  { href: "/councils", label: "Councils" },
  { href: "/decisions", label: "Case law" },
  { href: "/compare", label: "Compare" },
  { href: "/search", label: "Search" },
] as const;

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav aria-label="Primary" className="ml-4 hidden items-center gap-0.5 md:flex">
      {PRIMARY_NAV.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={isActive(pathname, l.href) ? "page" : undefined}
          className={cn(
            "rounded-md px-2.5 py-1.5 text-[0.8125rem] font-medium text-muted-foreground hover:bg-surface-muted hover:text-foreground",
            isActive(pathname, l.href) && "bg-surface-muted text-foreground",
          )}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

export function MobileNav({ signedIn, isModerator }: { signedIn: boolean; isModerator: boolean }) {
  const pathname = usePathname();
  const extra = signedIn
    ? [
        { href: "/dashboard", label: "Dashboard" },
        { href: "/bookmarks", label: "Bookmarks" },
        { href: "/notifications", label: "Notifications" },
        { href: "/settings", label: "Settings" },
        ...(isModerator ? [{ href: "/admin", label: "Administration" }] : []),
      ]
    : [
        { href: "/login", label: "Sign in" },
        { href: "/register", label: "Create an account" },
      ];
  return (
    <Dialog>
      <DialogTrigger className="inline-flex size-8 items-center justify-center rounded-md hover:bg-surface-muted md:hidden" aria-label="Open menu">
        <Menu className="size-5" />
      </DialogTrigger>
      <SheetContent side="left" title="Menu">
        <nav aria-label="Mobile" className="flex flex-col p-2">
          {[...PRIMARY_NAV, ...extra, { href: "/about", label: "About" }, { href: "/guidelines", label: "Community guidelines" }].map((l) => (
            <DialogClose asChild key={l.href}>
              <Link
                href={l.href}
                aria-current={isActive(pathname, l.href) ? "page" : undefined}
                className={cn("rounded-md px-3 py-2.5 text-sm hover:bg-surface-muted", isActive(pathname, l.href) && "bg-surface-muted font-medium")}
              >
                {l.label}
              </Link>
            </DialogClose>
          ))}
        </nav>
      </SheetContent>
    </Dialog>
  );
}
