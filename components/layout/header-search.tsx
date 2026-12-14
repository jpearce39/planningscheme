"use client";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { useState } from "react";

/** Compact search box. Clause numbers like "55.04-6" jump straight to search's exact-match results. */
export function HeaderSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form
      role="search"
      className="relative hidden lg:block"
      onSubmit={(e) => {
        e.preventDefault();
        const v = q.trim();
        router.push(v ? `/search?q=${encodeURIComponent(v)}` : "/search");
      }}
    >
      <label htmlFor="header-search" className="sr-only">Search planning provisions, discussions and decisions</label>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input
        id="header-search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search or clause no. (e.g. 55.04)"
        className="h-8 w-64 rounded-md border bg-background pl-8 pr-2 text-[0.8125rem] placeholder:text-muted-foreground focus:outline-2 focus:outline-ring xl:w-80"
      />
    </form>
  );
}
