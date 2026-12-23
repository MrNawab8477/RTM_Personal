"use client";

import { useState } from "react";

export function SecurityQuestionsForm({ questions, savedAnswers, action }: {
  questions: readonly string[];
  savedAnswers: readonly boolean[];
  action: (form: FormData) => Promise<void>;
}) {
  const hasSavedAnswers = savedAnswers.some(Boolean);
  const [editing, setEditing] = useState(!hasSavedAnswers);
  const [pending, setPending] = useState(false);
  async function submit(form: FormData) {
    setPending(true);
    if (hasSavedAnswers) setEditing(false);
    try {
      await action(form);
    } finally {
      setPending(false);
    }
  }
  return <>
    {hasSavedAnswers && <div className="form-stack recovery-settings">
      <h3>Saved answers</h3>
      {questions.map((question, index) => <label key={question}>{question}
        <input type="password" readOnly value={savedAnswers[index] ? "********" : ""} placeholder={savedAnswers[index] ? undefined : "Not set"} autoComplete="off" />
        <small>{savedAnswers[index] ? "Answer saved" : "Answer not saved"}</small>
      </label>)}
      <p className="hint">Saved answers are masked for security. Their original text cannot be displayed because only one-way hashes are stored.</p>
      {!editing && <button type="button" className="button" disabled={pending} onClick={() => setEditing(true)}>{pending ? "Saving answers..." : "Replace answers"}</button>}
    </div>}
    {editing && <form action={submit} className="form-stack recovery-settings">
      {hasSavedAnswers && <p className="hint">Enter both new answers and your current password. Existing answers remain unchanged until you save.</p>}
      <label>Current password<input name="currentPassword" type="password" required autoComplete="current-password" disabled={pending} /></label>
      {questions.map((question, index) => <label key={question}>{question}<input name={`answer${index + 1}`} type="password" required minLength={8} maxLength={200} autoComplete="off" disabled={pending} /></label>)}
      <div className="form-end">
        <button className="button primary" disabled={pending}>{pending ? "Saving answers..." : "Save recovery questions"}</button>
        {hasSavedAnswers && <button type="button" className="button" disabled={pending} onClick={() => setEditing(false)}>Cancel</button>}
      </div>
    </form>}
  </>;
}
