import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { withUserDb } from "@/lib/db";
import { getOwnProfile } from "@/lib/domain/profiles";
import { getNotificationPrefs, type NotificationPrefs } from "@/lib/domain/engagement";
import { updateProfileAction, requestProfessionalVerificationAction } from "@/app/actions/profile";
import { updateNotificationPrefsAction } from "@/app/actions/engagement";
import { PROFESSION_LABELS } from "@/lib/labels";
import { env } from "@/lib/env";
import { ActionForm } from "@/components/ui/action-form";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert, Card, PageHeader } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Settings", robots: { index: false } };

const PREF_LABELS: [keyof NotificationPrefs, string][] = [
  ["replies", "Replies to my discussions and answers to my questions"],
  ["mentions", "Mentions of my username"],
  ["acceptedAnswers", "When my answer is accepted"],
  ["followedProvisions", "New discussions on provisions I follow"],
  ["followedCouncils", "New discussions for councils I follow"],
  ["provisionChanges", "Amendments to provisions I follow or bookmarked"],
  ["moderation", "Moderation decisions about my contributions"],
];

export default async function SettingsPage() {
  const user = await requireUser("/settings");
  const [profile, prefs] = await withUserDb(user.id, (tx) => Promise.all([getOwnProfile(tx, user.id), getNotificationPrefs(tx)]));
  const emailConfigured = env().EMAIL_PROVIDER !== "none";
  return (
    <main className="mx-auto w-full max-w-2xl space-y-8 px-4 py-8">
      <PageHeader title="Settings" description={<>Signed in as @{user.username}. <Link className="underline" href={`/profile/${user.username}`}>View your public profile</Link>.</>} />

      <Card className="space-y-4 p-5" aria-labelledby="profile-h">
        <h2 id="profile-h" className="font-semibold">Public profile</h2>
        <p className="text-sm text-muted-foreground">Your email address is never shown publicly.</p>
        <ActionForm action={updateProfileAction} submitLabel="Save profile" className="space-y-4">
          <Field label="Display name" htmlFor="displayName"><Input id="displayName" name="displayName" required maxLength={80} defaultValue={profile?.displayName} /></Field>
          <Field label="Bio" htmlFor="bio" hint="Up to 1000 characters. Do not include contact details."><Textarea id="bio" name="bio" maxLength={1000} rows={3} defaultValue={profile?.bio ?? ""} /></Field>
          <Field label="Profession (self-declared)" htmlFor="profession" hint={profile?.professionVerified ? "Verified by a moderator. Changing it removes verification." : "Shown as self-declared unless verified."}>
            <Select id="profession" name="profession" defaultValue={profile?.profession ?? ""}>
              <option value="">Prefer not to say</option>
              {Object.entries(PROFESSION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Profession detail" htmlFor="professionDetail"><Input id="professionDetail" name="professionDetail" maxLength={200} defaultValue={profile?.professionDetail ?? ""} /></Field>
          <Field label="Organisation (optional)" htmlFor="organisation"><Input id="organisation" name="organisation" maxLength={200} defaultValue={profile?.organisation ?? ""} /></Field>
        </ActionForm>
      </Card>

      <Card className="space-y-4 p-5" aria-labelledby="pv-h">
        <h2 id="pv-h" className="font-semibold">Professional verification</h2>
        {profile?.professionVerified ? <Alert tone="success">Your profession is verified.</Alert> : (
          <>
            <p className="text-sm text-muted-foreground">
              Ask a moderator to verify your profession. Describe how it can be checked (for example a public register entry or employer page).
              Do not upload or paste identity documents. Verification shows that a moderator checked your stated profession, not that your contributions are correct.
            </p>
            <ActionForm action={requestProfessionalVerificationAction} submitLabel="Request verification" variant="outline" className="space-y-3">
              <Field label="Profession" htmlFor="pv-profession">
                <Select id="pv-profession" name="profession" required defaultValue={profile?.profession ?? ""}>
                  <option value="" disabled>Choose…</option>
                  {Object.entries(PROFESSION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              </Field>
              <Field label="How can this be checked?" htmlFor="evidenceNote"><Textarea id="evidenceNote" name="evidenceNote" required minLength={20} maxLength={2000} rows={3} /></Field>
            </ActionForm>
          </>
        )}
      </Card>

      <Card id="notifications" className="space-y-4 p-5" aria-labelledby="np-h">
        <h2 id="np-h" className="font-semibold">Notifications</h2>
        <ActionForm action={updateNotificationPrefsAction} submitLabel="Save notification preferences" className="space-y-3">
          <fieldset className="space-y-2">
            <legend className="sr-only">Notify me about</legend>
            {PREF_LABELS.map(([k, l]) => (
              <label key={k} className="flex items-center gap-2 text-sm"><Checkbox name={k} defaultChecked={prefs ? prefs[k] : true} /> {l}</label>
            ))}
          </fieldset>
          <label className="flex items-center gap-2 text-sm"><Checkbox name="emailEnabled" defaultChecked={prefs?.emailEnabled ?? false} /> Also send these by email</label>
          {!emailConfigured && <p className="text-xs text-muted-foreground">Email delivery is not configured on this instance, so notifications appear in PlanThread only.</p>}
        </ActionForm>
      </Card>
    </main>
  );
}
