import Link from "next/link";
import { Logo } from "./logo";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t bg-surface">
      <div className="mx-auto grid max-w-[1600px] gap-6 px-4 py-8 text-[0.8125rem] sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-2">
          <Logo />
          <p className="text-muted-foreground">Understand the rules. Discuss the interpretation.</p>
        </div>
        <div className="space-y-1.5 sm:col-span-1 lg:col-span-2">
          <p className="font-medium">Independent research tool</p>
          <p className="text-muted-foreground">
            PlanThread is independent and is not affiliated with, endorsed by or operated by the Victorian Government, the Department of
            Transport and Planning, VCAT or any council. Community content is user opinion and experience, not legal advice. Always check
            the official planning scheme and obtain professional advice for your circumstances.
          </p>
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-1.5 text-muted-foreground">
          <Link className="hover:text-foreground" href="/about">About</Link>
          <Link className="hover:text-foreground" href="/legal">Disclaimer &amp; terms</Link>
          <Link className="hover:text-foreground" href="/privacy">Privacy</Link>
          <Link className="hover:text-foreground" href="/guidelines">Community guidelines</Link>
          <Link className="hover:text-foreground" href="/schemes">Planning schemes</Link>
          <Link className="hover:text-foreground" href="/decisions">Case law</Link>
        </nav>
      </div>
    </footer>
  );
}
