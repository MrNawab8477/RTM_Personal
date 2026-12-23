import Link from "next/link";
import { register } from "./register-action";
import { googleAuthConfigured } from "@/lib/auth";
import { GoogleAuthButton } from "@/components/google-auth-button";

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <main className="auth-page"><div className="auth-card">
    <Link href="/login" className="brand"><span className="brand-mark">R</span><span>RentEase</span></Link>
    <p className="eyebrow">GET STARTED</p><h1>Create your account</h1>
    <p className="muted">Set up your landlord workspace.</p>
    {error && <p className="notice error" role="alert">{error}</p>}
    <GoogleAuthButton configured={googleAuthConfigured} />
    <p className="hint google-currency-note">New Google accounts use INR. No local password is created.</p>
    <form action={register} className="form-stack">
      <label>Full name<input name="name" required maxLength={100} /></label>
      <label>Email address<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
      <label>Password<input name="password" type="password" minLength={8} required autoComplete="new-password" /><small>At least 8 characters, up to 72 UTF-8 bytes.</small></label>
      <label>Account currency<select name="currency" defaultValue="INR"><option>INR</option><option>USD</option><option>SGD</option></select><small>All amounts in this account use this currency.</small></label>
      <button className="button primary wide">Create account</button>
    </form>
    <p className="auth-foot">Already have an account? <Link href="/login">Sign in</Link></p>
  </div></main>;
}
