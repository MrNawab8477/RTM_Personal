import Link from "next/link";
import { recoveryQuestions } from "@/lib/recovery";
import { resetPassword } from "./actions";

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <main className="auth-page"><div className="auth-card">
    <Link href="/login" className="brand"><span className="brand-mark">R</span><span>RentEase</span></Link>
    <h1>Reset your password</h1><p className="muted">Answer both questions enrolled in your account. Recovery must have been set up while signed in.</p>
    <p className="hint">Forgot your local password? A matching Gmail or Google Workspace account can recover your account through <Link className="text-button" href="/login">Continue with Google</Link>. First-time Google recovery disables the old password and recovery answers and signs out old sessions. Already connected to Google? Use the same button to sign in.</p>
    <p className="hint">No recovery answers enrolled? Ask the local administrator to restore password access. Recovery answers cannot be added from this signed-out page.</p>
    {error && <p className="notice error" role="alert">{error}</p>}
    <form action={resetPassword} className="form-stack">
      <label>Email address<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
      {recoveryQuestions.map((question, index) => <label key={question}>{question}<input name={`answer${index + 1}`} type="password" required minLength={8} maxLength={200} autoComplete="off" /></label>)}
      <label>New password<input name="password" type="password" required minLength={8} autoComplete="new-password" /></label>
      <label>Confirm new password<input name="confirmation" type="password" required minLength={8} autoComplete="new-password" /></label>
      <button className="button primary">Reset password</button>
    </form>
    <p className="auth-foot"><Link href="/login">Back to sign in</Link></p>
  </div></main>;
}
