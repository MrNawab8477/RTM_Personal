import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "./db";
import type { GoogleLinkAuthorization } from "./google-link";

const profileInput = z.object({
  sub: z.string().min(1).max(255),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  email_verified: z.literal(true),
  name: z.string().optional(),
  hd: z.string().trim().min(1).max(253).optional(),
});

const userSelect = { id: true, name: true, email: true, authVersion: true } satisfies Prisma.UserSelect;
type AuthUser = Prisma.UserGetPayload<{ select: typeof userSelect }>;
type GoogleResult = { ok: true; user: AuthUser } | { ok: false; error:
  "GoogleProfileInvalid" | "GoogleAccountExists" | "GoogleLinkExpired" | "GoogleLinkEmailMismatch" | "GoogleLinkConflict" |
  "GoogleRecoveryNeedsVerification" | "GoogleRecoveryUnavailable" };

async function googleTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (attempt < 2 && error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) continue;
      throw error;
    }
  }
  throw new Error("Could not complete Google account update.");
}

async function recoverGoogleAccount(profile: z.infer<typeof profileInput>): Promise<GoogleResult> {
  // Google is not authoritative for third-party email addresses without a hosted-domain claim.
  if (!profile.email.endsWith("@gmail.com") && !profile.hd) return { ok: false, error: "GoogleRecoveryNeedsVerification" };
  return googleTransaction(async (tx): Promise<GoogleResult> => {
    const identity = await tx.googleAccount.findUnique({ where: { id: profile.sub }, include: { user: { select: userSelect } } });
    if (identity) {
      if (identity.id !== profile.sub) return { ok: false, error: "GoogleLinkConflict" };
      return { ok: true, user: identity.user };
    }
    const owner = await tx.user.findUnique({
      where: { email: profile.email }, select: { ...userSelect, passwordHash: true, googleAccount: { select: { id: true } } },
    });
    if (owner?.googleAccount) return { ok: false, error: "GoogleLinkConflict" };
    if (!owner?.passwordHash || owner.email.trim().toLowerCase() !== profile.email) return { ok: false, error: "GoogleRecoveryUnavailable" };
    const user = await tx.user.update({
      where: { id: owner.id },
      data: {
        passwordHash: null, recoveryAnswer1Hash: null, recoveryAnswer2Hash: null,
        authVersion: { increment: 1 }, googleAccount: { create: { id: profile.sub } },
      },
      select: userSelect,
    });
    return { ok: true, user };
  });
}

async function findGoogleUser(id: string) {
  const account = await db.googleAccount.findUnique({ where: { id }, include: { user: { select: userSelect } } });
  if (account && account.id !== id) throw new Error("Google account identifier does not match the stored identity.");
  return account?.user;
}

export async function resolveGoogleAccount(profile: unknown, providerAccountId: string): Promise<GoogleResult> {
  const parsed = profileInput.safeParse(profile);
  if (!parsed.success || parsed.data.sub !== providerAccountId) return { ok: false, error: "GoogleProfileInvalid" };
  const { sub, email, name } = parsed.data;
  const known = await findGoogleUser(sub);
  if (known) return { ok: true, user: known };
  const existing = await db.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) return recoverGoogleAccount(parsed.data);
  try {
    const user = await db.user.create({
      data: {
        name: name?.trim().slice(0, 100) || email.slice(0, 100),
        email, currency: "INR", passwordHash: null,
        googleAccount: { create: { id: sub } },
      },
      select: userSelect,
    });
    return { ok: true, user };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const concurrent = await findGoogleUser(sub);
      if (concurrent) return { ok: true, user: concurrent };
      if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
        return recoverGoogleAccount(parsed.data);
      }
    }
    throw error;
  }
}

export async function linkGoogleAccount(profile: unknown, providerAccountId: string, authorization: GoogleLinkAuthorization): Promise<GoogleResult> {
  const parsed = profileInput.safeParse(profile);
  if (!parsed.success || parsed.data.sub !== providerAccountId) return { ok: false, error: "GoogleProfileInvalid" };
  const { sub, email } = parsed.data;
  return googleTransaction(async (tx): Promise<GoogleResult> => {
    const owner = await tx.user.findUnique({ where: { id: authorization.userId }, select: { ...userSelect, passwordHash: true } });
    if (!owner?.passwordHash || owner.authVersion !== authorization.authVersion) return { ok: false, error: "GoogleLinkExpired" };
    if (owner.email.trim().toLowerCase() !== email) return { ok: false, error: "GoogleLinkEmailMismatch" };
    const identity = await tx.googleAccount.findUnique({ where: { id: sub } });
    if (identity && (identity.id !== sub || identity.userId !== owner.id)) return { ok: false, error: "GoogleLinkConflict" };
    const connected = await tx.googleAccount.findUnique({ where: { userId: owner.id } });
    if (connected && connected.id !== sub) return { ok: false, error: "GoogleLinkConflict" };
    if (!identity) await tx.googleAccount.create({ data: { id: sub, userId: owner.id } });
    return { ok: true, user: { id: owner.id, name: owner.name, email: owner.email, authVersion: owner.authVersion } };
  });
}

export function googleAuthErrorMessage(error?: string) {
  if (!error) return "";
  if (error === "GoogleAccountExists" || error === "OAuthAccountNotLinked") {
    return "Use the Google account with the same Gmail or Google Workspace email to recover your existing account, or reset your password using recovery questions.";
  }
  if (error === "GoogleRecoveryNeedsVerification") return "Google cannot confirm current ownership of this non-Gmail email. Use enrolled recovery questions, or ask the local administrator to reset your password. Then connect Google in Settings.";
  if (error === "GoogleRecoveryUnavailable") return "No eligible password account could be recovered. Use its connected Google account or existing recovery method.";
  if (error === "GoogleLinkExpired") return "Google linking authorization expired or your session changed. Sign in again and confirm your current password in Settings.";
  if (error === "GoogleLinkEmailMismatch") return "Choose the Google account whose verified email matches your existing RentEase account.";
  if (error === "GoogleLinkConflict") return "This Google identity or RentEase account is already connected to a different account. No connection was changed.";
  if (error === "GoogleLinkFailed") return "Could not connect Google. Please confirm your password in Settings and try again.";
  if (error === "GoogleProfileInvalid") return "Google sign-in requires a valid Google account with a verified email address.";
  if (error === "AccessDenied") return "Google sign-in was not completed. Please try again.";
  if (error === "GoogleSignInFailed" || error.startsWith("OAuth")) {
    return "Could not sign in with Google. Please try again or check the application's Google configuration.";
  }
  return "Could not sign in. Please try again or check the application's authentication configuration.";
}
