import Link from "next/link";
import { LoginForm } from "./login-form";
import { googleAuthConfigured } from "@/lib/auth";
import { googleAuthErrorMessage } from "@/lib/google-auth";
import { GoogleAuthButton } from "@/components/google-auth-button";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string; error?: string; deleted?: string }> }) {
  const { reset, error, deleted } = await searchParams;
  return <main className="auth-page"><div className="auth-card">
    <Link href="/login" className="brand"><span className="brand-mark">R</span><span>RentEase</span></Link>
    <p className="eyebrow">WELCOME BACK</p><h1>Sign in to your account</h1>
    <p className="muted">Everything you need to manage your rentals, in one place.</p>
    {reset && <p className="notice success" role="status">Password reset. Sign in with your new password, then enroll new recovery answers in Settings.</p>}
    {deleted === "1" && <p className="notice success" role="status">Your account and rental data have been permanently deleted.</p>}
    {error && <p className="notice error" role="alert">{googleAuthErrorMessage(error)}</p>}
    <GoogleAuthButton configured={googleAuthConfigured} />
    <LoginForm />
    <p className="auth-foot"><Link href="/forgot-password">Forgot password?</Link></p>
    <p className="auth-foot">New to RentEase? <Link href="/register">Create an account</Link></p>
  </div></main>;
}
