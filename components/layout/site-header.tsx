import Link from "next/link";
import { Bell, Bookmark, LayoutDashboard, LogOut, Settings, Shield, User } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { unreadNotificationCount } from "@/lib/domain/engagement";
import { signOutAction } from "@/app/actions/auth";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme";
import { MobileNav, NavLinks } from "./nav-links";
import { HeaderSearch } from "./header-search";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown";

export async function SiteHeader() {
  const user = await getCurrentUser();
  const unread = user ? await withUserDb(user.id, (tx) => unreadNotificationCount(tx, user.id)).catch(() => 0) : 0;

  return (
    <header className="sticky top-0 z-40 border-b bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/85">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-3 sm:px-4">
        <MobileNav signedIn={!!user} isModerator={!!user?.isModerator} />
        <Logo />
        <NavLinks />
        <div className="ml-auto flex items-center gap-1.5">
          <HeaderSearch />
          <ThemeToggle />
          {user ? (
            <>
              <Link
                href="/notifications"
                className="relative inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-muted hover:text-foreground"
                aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
              >
                <Bell className="size-4" />
                {unread > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[0.625rem] font-semibold leading-4 text-white">
                    {unread > 99 ? "99+" : unread}
                  </span>
                )}
              </Link>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="gap-1.5 px-2" aria-label="Account menu">
                    <span className="inline-flex size-6 items-center justify-center rounded-full bg-secondary-soft text-xs font-semibold text-secondary">
                      {user.displayName.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="hidden max-w-28 truncate text-[0.8125rem] lg:inline">{user.username}</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-56">
                  <DropdownMenuLabel>
                    <div className="truncate font-medium text-foreground">{user.displayName}</div>
                    <div className="truncate text-xs text-muted-foreground">@{user.username} · {user.trustLevel === "trusted" ? "Trusted" : "New"} member</div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild><Link href="/dashboard"><LayoutDashboard className="size-4" /> Dashboard</Link></DropdownMenuItem>
                  <DropdownMenuItem asChild><Link href="/bookmarks"><Bookmark className="size-4" /> Bookmarks</Link></DropdownMenuItem>
                  <DropdownMenuItem asChild><Link href={`/profile/${user.username}`}><User className="size-4" /> Public profile</Link></DropdownMenuItem>
                  <DropdownMenuItem asChild><Link href="/settings"><Settings className="size-4" /> Settings</Link></DropdownMenuItem>
                  {user.isModerator && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem asChild><Link href="/admin"><Shield className="size-4" /> {user.isAdmin ? "Administration" : "Moderation"}</Link></DropdownMenuItem>
                    </>
                  )}
                  <DropdownMenuSeparator />
                  <form action={signOutAction}>
                    <DropdownMenuItem asChild>
                      <button type="submit" className="w-full"><LogOut className="size-4" /> Sign out</button>
                    </DropdownMenuItem>
                  </form>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm"><Link href="/login">Sign in</Link></Button>
              <Button asChild size="sm" className="hidden sm:inline-flex"><Link href="/register">Join</Link></Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
