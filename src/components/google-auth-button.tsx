"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";

export function GoogleAuthButton({ configured }: { configured: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start() {
    setBusy(true);
    setError("");
    try {
      await signIn("google", { callbackUrl: "/dashboard" });
    } catch (cause) {
      console.error("Could not start Google sign-in", cause);
      setError("Could not start Google sign-in. Please try again.");
      setBusy(false);
    }
  }

  return <div className="google-auth">
    <button type="button" className="button google-button wide" disabled={!configured || busy} onClick={start}>
      <span className="google-mark" aria-hidden="true">G</span>{busy ? "Connecting to Google..." : "Continue with Google"}
    </button>
    {!configured && <p className="hint">Google sign-in is not configured on this installation.</p>}
    {configured && <p className="hint">Forgot your password? A matching Gmail or Google Workspace account can recover your existing account. First-time recovery disables the old password and recovery answers and signs out old sessions. Your rental data stays unchanged.</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    <div className="auth-divider"><span>or use email and password</span></div>
  </div>;
}
