"use client";

import { signOut } from "next-auth/react";
import { useState } from "react";

export function SignOut({ className = "sign-out", label = "Sign out ↗" }: { className?: string; label?: string } = {}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    setBusy(true);
    setError("");
    try {
      await signOut({ callbackUrl: "/login" });
    } catch (cause) {
      console.error("Could not sign out", cause);
      setError("Could not sign out. Please try again.");
      setBusy(false);
    }
  }
  return <><button type="button" className={className} disabled={busy} onClick={logout}>{busy ? "Signing out..." : label}</button>
    {error && <p className="notice error" role="alert">{error}</p>}</>;
}
