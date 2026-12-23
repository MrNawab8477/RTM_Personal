"use client";

import { useActionState, useState } from "react";

export function ProfileForm({ name: initialName, email: initialEmail, canEditEmail, action }: {
  name: string; email: string; canEditEmail: boolean;
  action: (state: { error?: string }, form: FormData) => Promise<{ error?: string }>;
}) {
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [state, formAction, pending] = useActionState(action, {});
  const emailChanged = email.trim().toLowerCase() !== initialEmail.trim().toLowerCase();
  return <form action={formAction} className="form-stack profile-settings">
    <label>Full name<input name="name" required maxLength={100} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} disabled={pending} /></label>
    <label>Email address<input name="email" type="email" required maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} readOnly={!canEditEmail} disabled={pending} /></label>
    {canEditEmail ? <p className="hint">Changing your email requires your current password. Use the updated email for password sign-in and recovery. A connected Google account stays connected.</p>
      : <p className="hint">Your Google account email is read-only here. You can update your display name.</p>}
    {canEditEmail && emailChanged && <label>Current password to change email<input name="currentPassword" type="password" required autoComplete="current-password" disabled={pending} /></label>}
    {state.error && <p className="notice error" role="alert">{state.error}</p>}
    <button className="button primary" disabled={pending}>{pending ? "Saving profile..." : "Save profile"}</button>
  </form>;
}
