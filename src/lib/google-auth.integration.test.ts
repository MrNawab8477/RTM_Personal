import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "./db";
import { linkGoogleAccount, resolveGoogleAccount } from "./google-auth";
import { refreshAuthToken } from "./auth";

const fixture = randomUUID();
const googleId = `rentease-test-${fixture}`;
const passwordGoogleId = `rentease-password-test-${fixture}`;
const email = `google-${fixture}@example.invalid`;
const passwordEmail = `password-${fixture}@example.invalid`;
const recoveryEmail = `recovery-${fixture}@gmail.com`;
const recoveryGoogleId = `rentease-recovery-test-${fixture}`;
let recoveryOwnerId: string | undefined;

describe.skipIf(process.env.RENTEASE_GOOGLE_INTEGRATION !== "1")("Google PostgreSQL persistence", () => {
  afterAll(async () => {
    try {
      if (recoveryOwnerId) await db.tenant.deleteMany({ where: { ownerId: recoveryOwnerId } });
      await db.googleAccount.deleteMany({ where: { id: { in: [googleId, passwordGoogleId, recoveryGoogleId] } } });
      await db.user.deleteMany({ where: { email: { in: [email, passwordEmail, recoveryEmail] } } });
    } finally { await db.$disconnect(); }
  });

  it("persists a Google landlord and reuses its identity across sign-ins", async () => {
    const profile = { sub: googleId, email, name: "Google integration fixture", email_verified: true };
    const result = await resolveGoogleAccount(profile, googleId);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.user.id).not.toBe(googleId);
    const saved = await db.user.findUniqueOrThrow({ where: { id: result.user.id }, include: { googleAccount: true } });
    expect(saved.currency).toBe("INR");
    expect(saved.passwordHash).toBeNull();
    expect(saved.googleAccount?.id).toBe(googleId);
    const repeated = await resolveGoogleAccount({ ...profile, email: `changed-${fixture}@example.invalid` }, googleId);
    expect(repeated).toEqual(result);
    expect(await db.googleAccount.count({ where: { id: googleId } })).toBe(1);
  });

  it("preserves a password account until explicitly connected, then reuses its original identity", async () => {
    const passwordHash = await hash(randomUUID(), 4);
    const saved = await db.user.create({ data: { name: "Password integration fixture", email: passwordEmail, passwordHash, currency: "USD" } });
    expect(await resolveGoogleAccount({
      sub: passwordGoogleId, email: passwordEmail, name: "Google fixture", email_verified: true,
    }, passwordGoogleId)).toEqual({ ok: false, error: "GoogleRecoveryNeedsVerification" });
    expect(await db.googleAccount.count({ where: { userId: saved.id } })).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { id: saved.id } })).passwordHash).toBe(passwordHash);
    const profile = { sub: passwordGoogleId, email: passwordEmail, name: "Google fixture", email_verified: true };
    const connected = await linkGoogleAccount(profile, passwordGoogleId, { userId: saved.id, authVersion: saved.authVersion });
    expect(connected.ok).toBe(true);
    if (!connected.ok) throw new Error(connected.error);
    expect(connected.user.id).toBe(saved.id);
    expect(await resolveGoogleAccount(profile, passwordGoogleId)).toEqual(connected);
    const unchanged = await db.user.findUniqueOrThrow({ where: { id: saved.id } });
    expect(unchanged.passwordHash).toBe(passwordHash);
    expect(unchanged.currency).toBe("USD");
    expect(unchanged.name).toBe(saved.name);
  });

  it("recovers the same landlord and tenant while revoking old credentials and sessions exactly once", async () => {
    const owner = await db.user.create({ data: {
      name: "Recovery integration fixture", email: recoveryEmail, currency: "SGD", passwordHash: await hash(randomUUID(), 4),
      recoveryAnswer1Hash: "fixture-answer-one", recoveryAnswer2Hash: "fixture-answer-two",
    } });
    recoveryOwnerId = owner.id;
    const tenant = await db.tenant.create({ data: { ownerId: owner.id, name: "Recovery tenant fixture" } });
    const profile = { sub: recoveryGoogleId, email: recoveryEmail, name: "Different Google name", email_verified: true };
    const result = await resolveGoogleAccount(profile, recoveryGoogleId);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.user.id).toBe(owner.id);
    const saved = await db.user.findUniqueOrThrow({ where: { id: owner.id }, include: { googleAccount: true } });
    expect(saved.name).toBe(owner.name);
    expect(saved.currency).toBe("SGD");
    expect(saved.passwordHash).toBeNull();
    expect(saved.recoveryAnswer1Hash).toBeNull();
    expect(saved.recoveryAnswer2Hash).toBeNull();
    expect(saved.authVersion).toBe(owner.authVersion + 1);
    expect(saved.googleAccount?.id).toBe(recoveryGoogleId);
    expect(await db.tenant.findUniqueOrThrow({ where: { id: tenant.id } })).toEqual(tenant);
    expect((await refreshAuthToken({ sub: owner.id, authVersion: owner.authVersion })).sub).toBeUndefined();
    expect((await refreshAuthToken({ sub: owner.id, authVersion: saved.authVersion })).sub).toBe(owner.id);
    expect(await resolveGoogleAccount(profile, recoveryGoogleId)).toEqual(result);
    expect((await db.user.findUniqueOrThrow({ where: { id: owner.id } })).authVersion).toBe(saved.authVersion);
  });
});
