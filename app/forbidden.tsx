import Link from "next/link";

export default function Forbidden() {
  return (
    <main className="mx-auto max-w-xl px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold">You do not have access to this page</h1>
      <p className="mt-2 text-muted-foreground">This area is for moderators or administrators.</p>
      <p className="mt-6"><Link className="underline" href="/">Return home</Link></p>
    </main>
  );
}
