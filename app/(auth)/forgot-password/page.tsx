import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { ForgotPasswordForm } from "@/components/auth/auth-forms";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false } };

export default function ForgotPasswordPage() {
  return (
    <AuthCard title="Reset your password" description="Enter your account email. If an account exists, we will send a reset link."
      footer={<Link className="underline" href="/login">Back to sign in</Link>}>
      <ForgotPasswordForm />
    </AuthCard>
  );
}
