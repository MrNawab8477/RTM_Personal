import { recoveryQuestions } from "@/lib/recovery";
import { requireUser } from "@/lib/session";
import { deleteAccount, prepareGoogleLink, saveProfile, saveRecovery } from "./actions";
import { db } from "@/lib/db";
import { googleAuthConfigured } from "@/lib/auth";
import { googleAuthErrorMessage } from "@/lib/google-auth";
import { GoogleLinkForm } from "@/components/google-link-form";
import { ProfileForm } from "@/components/profile-form";
import { SecurityQuestionsForm } from "@/components/security-questions-form";
import { DeleteAccountForm } from "@/components/delete-account-form";
import { SignOut } from "../sign-out";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; success?: string; profileSaved?: string; googleLinked?: string; googleError?: string }> }) {
  const user = await requireUser();
  const { error, success, profileSaved, googleLinked, googleError } = await searchParams;
  const googleAccount = user.passwordHash ? await db.googleAccount.findUnique({ where: { userId: user.id }, select: { id: true } }) : null;
  const enrolled = Boolean(user.recoveryAnswer1Hash && user.recoveryAnswer2Hash);
  return <>
    <div className="page-heading"><div><h1>Account settings</h1><p>Manage your account and sign-in options.</p></div></div>
    {error && <p className="notice error" role="alert">{error}</p>}
    {success && <p className="notice success" role="status">Recovery questions saved.</p>}
    {profileSaved === "1" && <p className="notice success" role="status">Profile updated.</p>}
    {googleError && <p className="notice error" role="alert">{googleAuthErrorMessage(googleError)}</p>}
    {googleLinked && googleAccount && <p className="notice success" role="status">Google connected. Your existing account and rental data are unchanged.</p>}
    <section className="panel profile-panel"><h2>Profile</h2>
      <p className="hint">Update your name and email. Your account currency and rental records will not change.</p>
      <ProfileForm name={user.name} email={user.email} canEditEmail={Boolean(user.passwordHash)} action={saveProfile} />
    </section>
    {user.passwordHash && <section className="panel google-connection"><h2>Google sign-in</h2>
      {googleAccount ? <p className="hint">Google is connected. You can sign in with Google or your existing password. Your password recovery questions still work.</p> : <>
        <p className="hint">Connect the Google account with verified email <strong>{user.email}</strong>. Confirm your current password first. Your account, currency and rental data will stay the same.</p>
        <GoogleLinkForm configured={googleAuthConfigured} action={prepareGoogleLink} />
      </>}
    </section>}
    {user.passwordHash ? <section className="panel"><h2>Security questions</h2>
      <p className="hint">Status: {enrolled ? "Enrolled" : "Not enrolled"}. Questions are weaker than email-based recovery. Use private, hard-to-guess answers of at least 8 characters, not publicly known facts.</p>
      <SecurityQuestionsForm key={`${Boolean(user.recoveryAnswer1Hash)}-${Boolean(user.recoveryAnswer2Hash)}`} questions={recoveryQuestions} savedAnswers={[Boolean(user.recoveryAnswer1Hash), Boolean(user.recoveryAnswer2Hash)]} action={saveRecovery} />
      <p className="hint">Answers ignore letter case and extra spaces. After resetting your password, enroll new answers here. Password reset signs out existing sessions.</p>
    </section> : <section className="panel"><h2>Google sign-in</h2>
      <p className="hint">This account signs in with Google and has no local password. Use Continue with Google on the sign-in page. Manage password changes and recovery through your Google account.</p>
    </section>}
    <section className="panel settings-account-actions"><h2>Account session</h2>
      <p className="hint">Log out of this browser without changing your account or rental data.</p>
      <SignOut className="button" label="Log out" />
    </section>
    <section className="panel danger-zone"><h2>Delete account</h2>
      <p className="hint">Permanently remove your account and all its rental data. Other landlords&apos; accounts are not affected. Export anything you need before continuing.</p>
      <DeleteAccountForm email={user.email} passwordAccount={Boolean(user.passwordHash)} googleConfigured={googleAuthConfigured} action={deleteAccount} />
    </section>
  </>;
}
