"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { compare } from "bcryptjs";
import { enrollRecovery, recoveryFields, reserveRecoveryAttempt } from "@/lib/recovery";
import { requireUser } from "@/lib/session";
import { authOptions, googleAuthConfigured } from "@/lib/auth";
import { authorizeGoogleLink } from "@/lib/google-link";
import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { deleteOwnedAccount } from "@/lib/account";

const input = z.object({
  currentPassword: z.string().min(1).refine((value) => Buffer.byteLength(value, "utf8") <= 72, "Password is too long."),
  ...recoveryFields,
});

const profileInput = z.object({
  name: z.string().trim().min(1, "Enter your full name.").max(100, "Name must be at most 100 characters."),
  email: z.string().trim().email("Enter a valid email address.").max(254, "Email must be at most 254 characters.").transform((value) => value.toLowerCase()),
});

export async function deleteAccount(form: FormData): Promise<{ error?: string; deleted?: true }> {
  const user = await requireUser();
  const email = profileInput.shape.email.safeParse(form.get("confirmationEmail"));
  if (!email.success || email.data !== user.email.trim().toLowerCase() || form.get("confirmDeletion") !== "on") {
    return { error: "Type your account email and confirm permanent deletion of all your rental data." };
  }
  try {
    if (!(await reserveRecoveryAttempt(`delete-account:${user.id}`))) return { error: "Too many deletion attempts. Wait 15 minutes and try again." };
    if (user.passwordHash) {
      const password = input.shape.currentPassword.safeParse(form.get("currentPassword"));
      if (!password.success || !(await compare(password.data, user.passwordHash))) return { error: "Enter your correct current password to delete your account." };
    } else {
      const session = await getServerSession(authOptions);
      const authenticatedAt = session?.user?.authenticatedAt;
      const now = Date.now();
      if (session?.user?.id !== user.id || session.user.authProvider !== "google" ||
          typeof authenticatedAt !== "number" || !Number.isSafeInteger(authenticatedAt) ||
          now - authenticatedAt < 0 || now - authenticatedAt > 5 * 60_000) {
        return { error: "Verify with Google again, then confirm deletion within five minutes." };
      }
    }
    if (!(await deleteOwnedAccount(user))) return { error: "Your account changed during confirmation. Sign in again and retry." };
    return { deleted: true };
  } catch (error) {
    console.error("Account deletion failed", error);
    return { error: "Could not delete your account. No partial deletion was committed. Please try again later." };
  }
}

export async function saveProfile(_state: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const user = await requireUser();
  const parsed = profileInput.safeParse({ name: form.get("name"), email: form.get("email") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const emailChanged = parsed.data.email !== user.email.trim().toLowerCase();
  try {
    if (emailChanged) {
      if (!user.passwordHash) return { error: "Google-only account email cannot be changed here. Manage your email through Google." };
      const password = input.shape.currentPassword.safeParse(form.get("currentPassword"));
      if (!password.success) return { error: "Enter your current password to change your email address." };
      if (!(await reserveRecoveryAttempt(`profile-email:${user.id}`)) || !(await compare(password.data, user.passwordHash))) {
        return { error: "Could not update email. Check your current password or wait 15 minutes after repeated attempts." };
      }
    }
    const updated = await db.user.updateMany({
      where: { id: user.id, authVersion: user.authVersion, passwordHash: user.passwordHash, email: user.email },
      data: parsed.data,
    });
    if (updated.count !== 1) return { error: "Your account changed while saving. Reload Settings and try again." };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "This email address is already used by another account." };
    }
    console.error("Profile update failed", error);
    return { error: "Profile updates are unavailable. Please try again later." };
  }
  revalidatePath("/", "layout");
  redirect("/settings?profileSaved=1");
}

export async function prepareGoogleLink(form: FormData): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!googleAuthConfigured) return { error: "Google sign-in is not configured on this installation." };
  const password = input.shape.currentPassword.safeParse(form.get("currentPassword"));
  if (!password.success || !user.passwordHash) return { error: "Confirm the current password for this account before connecting Google." };
  try {
    if (!(await reserveRecoveryAttempt(`google-link:${user.id}`)) || !(await compare(password.data, user.passwordHash))) {
      return { error: "Could not authorize Google linking. Check your password or wait 15 minutes after repeated attempts." };
    }
    await authorizeGoogleLink(user);
    return {};
  } catch (error) {
    console.error("Google linking authorization failed", error);
    return { error: "Could not authorize Google linking. Please try again later." };
  }
}

export async function saveRecovery(form: FormData) {
  const user = await requireUser();
  if (!user.passwordHash) redirect("/settings?error=" + encodeURIComponent("This account uses Google sign-in. Manage password recovery through your Google account."));
  const parsed = input.safeParse(Object.fromEntries(form));
  let error = "";
  if (!parsed.success) error = parsed.error.issues[0]?.message ?? "Check the form.";
  else {
    try {
      const { currentPassword, answer1, answer2 } = parsed.data;
      if (!(await enrollRecovery(user.id, currentPassword, answer1, answer2))) {
        error = "Could not save recovery questions. Check your current password or wait 15 minutes after repeated attempts.";
      }
    } catch (cause) {
      console.error("Recovery enrollment failed", cause);
      error = "Recovery settings are unavailable. Please try again later.";
    }
  }
  redirect(`/settings?${error ? `error=${encodeURIComponent(error)}` : "success=1"}`);
}
