"use client";

import { useState } from "react";
import { signIn, signOut } from "next-auth/react";

export function DeleteAccountForm({ email, passwordAccount, googleConfigured, action }: {
  email: string; passwordAccount: boolean; googleConfigured: boolean;
  action: (form: FormData) => Promise<{ error?: string; deleted?: true }>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function verifyGoogle() {
    setBusy(true);
    setError("");
    try {
      await signIn("google", { callbackUrl: "/settings" });
    } catch (cause) {
      console.error("Could not verify Google for account deletion", cause);
      setError("Could not verify with Google. Please try again.");
      setBusy(false);
    }
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    let deleted = false;
    try {
      const result = await action(new FormData(form));
      if (!result.deleted) {
        if (!result.error) console.error("Account deletion returned no outcome");
        setError(result.error ?? "Could not confirm account deletion. Please try again.");
        setBusy(false);
        return;
      }
      deleted = true;
      form.reset();
      await signOut({ callbackUrl: "/login?deleted=1" });
    } catch (cause) {
      console.error(deleted ? "Account deleted but sign-out failed" : "Could not delete account", cause);
      setError(deleted ? "Your account was deleted, but sign-out could not complete. Refresh the page to return to sign-in." : "Could not delete your account. Sign in again and try again.");
      setBusy(false);
    }
  }
  if (!confirming) return <button type="button" className="button danger" onClick={() => { setError(""); setConfirming(true); }}>Delete account</button>;
  return <form onSubmit={submit} className="form-stack recovery-settings">
    <p className="notice error">This permanently deletes your account, properties, units, tenants, leases, invoices, payments, expenses and Google connection. This cannot be undone.</p>
    <label>Type your account email: {email}<input name="confirmationEmail" type="email" required maxLength={254} autoComplete="off" disabled={busy} /></label>
    {passwordAccount ? <label>Current password to delete account<input name="currentPassword" type="password" required autoComplete="current-password" disabled={busy} /></label> : <>
      <p className="hint">Google-only accounts must verify with Google within five minutes before deletion.</p>
      <button type="button" className="button" onClick={verifyGoogle} disabled={!googleConfigured || busy}>Verify with Google</button>
      {!googleConfigured && <p className="hint">Google sign-in is not configured on this installation.</p>}
    </>}
    <label className="delete-confirmation"><input name="confirmDeletion" type="checkbox" required disabled={busy} /><span>I understand that my account and all rental data will be permanently deleted.</span></label>
    {error && <p className="notice error" role="alert">{error}</p>}
    <div className="account-action-buttons">
      <button className="button danger" disabled={busy}>{busy ? "Processing..." : "Permanently delete account"}</button>
      <button type="button" className="button" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
    </div>
  </form>;
}
