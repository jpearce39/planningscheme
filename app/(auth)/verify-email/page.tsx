import type { Metadata } from "next";
import { AuthCard } from "@/components/auth/auth-card";
import { ResendVerificationForm } from "@/components/auth/auth-forms";
import { VerifyEmailForm } from "@/components/auth/verify-email-form";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Verify your email", robots: { index: false } };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const user = await getCurrentUser();
  if (token) {
    return (
      <AuthCard title="Verify your email" description="Confirm the address for your PlanThread account.">
        <VerifyEmailForm token={token} />
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Verify your email"
      description={user?.emailConfirmed ? "Your email address is already verified." : "Use the link in the verification email we sent. Links expire after 48 hours."}>
      {!user?.emailConfirmed && <ResendVerificationForm email={user?.email ?? undefined} />}
    </AuthCard>
  );
}
