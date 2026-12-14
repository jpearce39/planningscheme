import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { SignUpForm } from "@/components/auth/auth-forms";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Create an account", robots: { index: false } };

export default async function RegisterPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <AuthCard title="Create an account"
      description="New accounts start at the NEW trust level: first contributions are reviewed by a moderator before they are published."
      footer={<>Already have an account? <Link className="underline" href="/login">Sign in</Link></>}>
      <SignUpForm />
    </AuthCard>
  );
}
