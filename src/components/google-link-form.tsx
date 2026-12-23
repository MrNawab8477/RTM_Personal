"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";

export function GoogleLinkForm({ configured, action }: {
  configured: boolean;
  action: (form: FormData) => Promise<{ error?: string }>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      const result = await action(new FormData(form));
      if (result.error) {
        setError(result.error);
        setBusy(false);
        return;
      }
      form.reset();
      await signIn("google", { callbackUrl: "/settings?googleLinked=1" });
    } catch (cause) {
      console.error("Could not start Google linking", cause);
      setError("Could not connect Google. Please confirm your password and try again.");
      setBusy(false);
    }
  }
  return <form className="form-stack recovery-settings" onSubmit={submit}>
    <label>Current password to connect Google<input name="currentPassword" type="password" required autoComplete="current-password" disabled={!configured || busy} /></label>
    {error && <p className="notice error" role="alert">{error}</p>}
    <button type="submit" className="button primary" disabled={!configured || busy}>{busy ? "Connecting to Google..." : "Connect Google"}</button>
    {!configured && <p className="hint">Google sign-in is not configured on this installation.</p>}
  </form>;
}
