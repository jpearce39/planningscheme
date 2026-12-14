import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-muted-foreground">The page may have moved, or the provision may not exist in this scheme.</p>
      <div className="mt-6 flex justify-center gap-2">
        <Button asChild><Link href="/schemes">Browse schemes</Link></Button>
        <Button asChild variant="outline"><Link href="/search">Search</Link></Button>
      </div>
    </main>
  );
}
