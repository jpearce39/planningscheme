import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { SignInForm } from "@/components/auth/auth-forms";
import { getCurrentUser } from "@/lib/auth";
import { safeRedirectPath } from "@/lib/utils";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const safeNext = safeRedirectPath(next, "/dashboard");
  if (await getCurrentUser()) redirect(safeNext);
  return (
    <AuthCard title="Sign in to PlanThread" description="Reading is open to everyone. An account lets you discuss, ask, vote and follow."
      footer={<>New here? <Link className="underline" href="/register">Create an account</Link></>}>
      <SignInForm next={safeNext} />
    </AuthCard>
  );
}
