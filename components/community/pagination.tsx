import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Server-rendered pagination that preserves the current query string. */
export function Pagination({ page, total, pageSize, basePath, params, param = "page" }: {
  page: number; total: number; pageSize: number; basePath: string; params: Record<string, string | undefined>; param?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "" && k !== param) sp.set(k, v);
    if (p > 1) sp.set(param, String(p));
    const qs = sp.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const cls = "inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-[0.8125rem] hover:bg-surface-muted";
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-2 pt-2">
      {page > 1 ? <Link className={cls} href={href(page - 1)} rel="prev"><ChevronLeft className="size-4" /> Previous</Link> : <span />}
      <span className="text-xs text-muted-foreground">Page {page} of {pages}</span>
      {page < pages ? <Link className={cn(cls)} href={href(page + 1)} rel="next">Next <ChevronRight className="size-4" /></Link> : <span />}
    </nav>
  );
}
