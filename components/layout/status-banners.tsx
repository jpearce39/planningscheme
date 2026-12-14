import Link from "next/link";
import { AlertTriangle, FlaskConical } from "lucide-react";
import { env } from "@/lib/env";
import { getSiteStatus } from "@/lib/domain/site";

/** Honest, persistent notices about the state of the data and environment. */
export async function StatusBanners() {
  const status = await getSiteStatus();
  const e = env();
  const banners: React.ReactNode[] = [];

  if (!status.databaseReachable) {
    banners.push(
      <div key="db" role="alert" className="flex items-center gap-2 bg-danger-soft px-4 py-1.5 text-[0.8125rem] text-danger">
        <AlertTriangle className="size-4 shrink-0" aria-hidden />
        The database is not reachable. Content cannot be shown until it is configured (see README).
      </div>,
    );
  } else if (status.syntheticSchemeCount > 0 || status.importedSchemeCount === 0) {
    banners.push(
      <div key="synthetic" className="flex items-center gap-2 border-b border-warning/30 bg-warning-soft px-4 py-1.5 text-[0.8125rem] text-warning">
        <FlaskConical className="size-4 shrink-0" aria-hidden />
        <span>
          {status.importedSchemeCount === 0
            ? "No official planning scheme text has been imported yet. "
            : "Some content on this deployment is synthetic test data. "}
          Items marked <strong>Synthetic</strong> are not real planning law. <Link href="/about#data" className="underline">About the data</Link>
        </span>
      </div>,
    );
  }

  if (e.AUTH_PROVIDER === "local") {
    banners.push(
      <div key="auth" className="bg-accent px-4 py-1 text-center text-xs text-accent-foreground">
        Development mode: local authentication. Emails are captured at <Link href="/dev/mailbox" className="underline">/dev/mailbox</Link>, not sent.
      </div>,
    );
  }

  return banners.length ? <div>{banners}</div> : null;
}
