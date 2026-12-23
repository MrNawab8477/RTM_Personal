"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { passwordInput, recoveryFailure, recoveryFields, resetWithAnswers } from "@/lib/recovery";

const input = z.object({
  email: z.string().trim().email().max(254),
  ...recoveryFields,
  password: passwordInput,
  confirmation: z.string(),
}).refine((data) => data.password === data.confirmation, { message: "Passwords do not match." });

export async function resetPassword(form: FormData) {
  const parsed = input.safeParse(Object.fromEntries(form));
  let error = "";
  if (!parsed.success) error = parsed.error.issues[0]?.message ?? "Check the form.";
  else {
    try {
      const { email, answer1, answer2, password } = parsed.data;
      if (!(await resetWithAnswers(email, answer1, answer2, password))) error = recoveryFailure;
    } catch (cause) {
      console.error("Password recovery failed", cause);
      error = "Password recovery is unavailable. Please try again later.";
    }
  }
  if (error) redirect(`/forgot-password?error=${encodeURIComponent(error)}`);
  redirect("/login?reset=1");
}
