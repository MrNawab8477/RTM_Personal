import { randomUUID } from "node:crypto";
import { compare, hash } from "bcryptjs";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../src/lib/db";
import { refreshAuthToken } from "../src/lib/auth";
import { resetAccountPassword } from "./recover-account.mjs";

const email = `admin-recovery-${randomUUID()}@example.invalid`;
const googleId = `admin-recovery-${randomUUID()}`;
let ownerId: string | undefined;

describe.skipIf(process.env.RENTEASE_RECOVERY_INTEGRATION !== "1")("Local administrator PostgreSQL recovery", () => {
  afterAll(async () => {
    try {
      if (ownerId) {
        await db.tenant.deleteMany({ where: { ownerId } });
        await db.googleAccount.deleteMany({ where: { id: googleId } });
        await db.user.deleteMany({ where: { id: ownerId } });
      }
    } finally { await db.$disconnect(); }
  });

  it("persists a password reset while preserving the landlord, tenant, currency and Google connection", async () => {
    const originalPassword = randomUUID();
    const newPassword = randomUUID();
    const owner = await db.user.create({ data: {
      name: "Local recovery fixture", email, passwordHash: await hash(originalPassword, 4), currency: "USD",
      recoveryAnswer1Hash: "old-fixture-answer-one", recoveryAnswer2Hash: "old-fixture-answer-two",
      googleAccount: { create: { id: googleId } },
    } });
    ownerId = owner.id;
    const tenant = await db.tenant.create({ data: { ownerId, name: "Local recovery tenant fixture" } });
    await resetAccountPassword(email, newPassword);
    const saved = await db.user.findUniqueOrThrow({ where: { id: ownerId }, include: { googleAccount: true } });
    expect(saved.name).toBe(owner.name);
    expect(saved.email).toBe(email);
    expect(saved.currency).toBe("USD");
    expect(saved.googleAccount?.id).toBe(googleId);
    expect(saved.recoveryAnswer1Hash).toBeNull();
    expect(saved.recoveryAnswer2Hash).toBeNull();
    expect(saved.authVersion).toBe(owner.authVersion + 1);
    if (!saved.passwordHash) throw new Error("Password reset did not persist");
    expect(await compare(newPassword, saved.passwordHash)).toBe(true);
    expect(await compare(originalPassword, saved.passwordHash)).toBe(false);
    expect(await db.tenant.findUniqueOrThrow({ where: { id: tenant.id } })).toEqual(tenant);
    expect((await refreshAuthToken({ sub: ownerId, authVersion: owner.authVersion })).sub).toBeUndefined();
  });
});
