import { Prisma } from "@prisma/client";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  googleAccount: { findUnique: vi.fn(), create: vi.fn() },
  user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("./db", () => ({ db: mocks }));
import { linkGoogleAccount, resolveGoogleAccount } from "./google-auth";

const profile = { sub: "google-123", name: "Google Landlord", email: " OWNER@example.com ", email_verified: true };
const user = { id: "landlord-123", name: "Google Landlord", email: "owner@example.com", authVersion: 0 };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.googleAccount.findUnique.mockResolvedValue(null);
  mocks.user.findUnique.mockResolvedValue(null);
  mocks.user.create.mockResolvedValue(user);
  mocks.user.update.mockResolvedValue({ ...user, authVersion: 1 });
  mocks.$transaction.mockImplementation(async (callback) => callback(mocks));
});

it.each([
  { ...profile, email_verified: false },
  { ...profile, email_verified: "true" },
  { ...profile, sub: "another-google-account" },
  { ...profile, email: "not-an-email" },
  undefined,
])("rejects invalid or unverified profiles before accessing accounts", async (input) => {
  expect(await resolveGoogleAccount(input, profile.sub)).toEqual({ ok: false, error: "GoogleProfileInvalid" });
  expect(mocks.googleAccount.findUnique).not.toHaveBeenCalled();
  expect(mocks.user.create).not.toHaveBeenCalled();
});

it("creates the INR landlord and Google identity together without a local password", async () => {
  expect(await resolveGoogleAccount(profile, profile.sub)).toEqual({ ok: true, user });
  expect(mocks.user.create).toHaveBeenCalledWith(expect.objectContaining({
    data: {
      name: "Google Landlord", email: "owner@example.com", currency: "INR", passwordHash: null,
      googleAccount: { create: { id: profile.sub } },
    },
  }));
});

it("uses the persisted Google identity even when Google's email changes", async () => {
  mocks.googleAccount.findUnique.mockResolvedValue({ id: profile.sub, user });
  expect(await resolveGoogleAccount({ ...profile, email: "changed@example.com" }, profile.sub)).toEqual({ ok: true, user });
  expect(mocks.user.findUnique).not.toHaveBeenCalled();
  expect(mocks.user.create).not.toHaveBeenCalled();
});

it("does not recover a third-party email using Google's historical verification alone", async () => {
  mocks.user.findUnique.mockResolvedValue({ id: "password-account" });
  expect(await resolveGoogleAccount(profile, profile.sub)).toEqual({ ok: false, error: "GoogleRecoveryNeedsVerification" });
  expect(mocks.user.create).not.toHaveBeenCalled();
  expect(mocks.user.update).not.toHaveBeenCalled();
});

it("reuses an identity created by a simultaneous Google sign-in", async () => {
  mocks.user.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("Unique conflict", { code: "P2002", clientVersion: "6.19.3" }));
  mocks.googleAccount.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: profile.sub, user });
  expect(await resolveGoogleAccount(profile, profile.sub)).toEqual({ ok: true, user });
});

it("rejects concurrent third-party email registration without credential revocation", async () => {
  mocks.user.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("Unique conflict", { code: "P2002", clientVersion: "6.19.3" }));
  mocks.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "password-account" });
  expect(await resolveGoogleAccount(profile, profile.sub)).toEqual({ ok: false, error: "GoogleRecoveryNeedsVerification" });
  expect(mocks.user.update).not.toHaveBeenCalled();
});

it.each([
  { ...profile, email: "owner@gmail.com" },
  { ...profile, hd: "example.com" },
])("recovers an authoritative matching email and revokes old credentials atomically", async (googleProfile) => {
  const owner = { ...user, email: googleProfile.email.trim().toLowerCase(), passwordHash: "local-hash", googleAccount: null };
  mocks.user.findUnique.mockResolvedValue(owner);
  mocks.user.update.mockResolvedValue({ ...user, email: owner.email, authVersion: 1 });
  expect(await resolveGoogleAccount(googleProfile, profile.sub)).toEqual({ ok: true, user: { ...user, email: owner.email, authVersion: 1 } });
  expect(mocks.user.create).not.toHaveBeenCalled();
  expect(mocks.user.update).toHaveBeenCalledWith({
    where: { id: user.id },
    data: {
      passwordHash: null, recoveryAnswer1Hash: null, recoveryAnswer2Hash: null,
      authVersion: { increment: 1 }, googleAccount: { create: { id: profile.sub } },
    },
    select: { id: true, name: true, email: true, authVersion: true },
  });
  expect(mocks.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
});

it.each([
  { ...user, email: "owner@gmail.com", passwordHash: "local-hash", googleAccount: { id: "another-google" } },
  { ...user, email: "owner@gmail.com", passwordHash: null, googleAccount: null },
  { ...user, email: "different@gmail.com", passwordHash: "local-hash", googleAccount: null },
])("does not replace existing connections or recover ineligible or mismatched accounts", async (owner) => {
  mocks.user.findUnique.mockResolvedValue(owner);
  expect(await resolveGoogleAccount({ ...profile, email: "owner@gmail.com" }, profile.sub)).toEqual({
    ok: false, error: owner.googleAccount ? "GoogleLinkConflict" : "GoogleRecoveryUnavailable",
  });
  expect(mocks.user.update).not.toHaveBeenCalled();
});

it("retries recovery conflicts and reuses a connection completed by another callback", async () => {
  mocks.user.findUnique.mockResolvedValue({ id: user.id });
  mocks.$transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Retry", { code: "P2034", clientVersion: "6.19.3" }));
  mocks.googleAccount.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: profile.sub, user: { ...user, authVersion: 1 } });
  expect(await resolveGoogleAccount({ ...profile, email: "owner@gmail.com" }, profile.sub)).toEqual({ ok: true, user: { ...user, authVersion: 1 } });
  expect(mocks.$transaction).toHaveBeenCalledTimes(2);
  expect(mocks.user.update).not.toHaveBeenCalled();
});

it("recovers an authoritative email registration race instead of creating a duplicate landlord", async () => {
  mocks.user.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("Unique conflict", { code: "P2002", clientVersion: "6.19.3" }));
  mocks.user.findUnique.mockResolvedValueOnce(null).mockResolvedValue({ ...user, email: "owner@gmail.com", passwordHash: "local-hash", googleAccount: null });
  expect((await resolveGoogleAccount({ ...profile, email: "owner@gmail.com" }, profile.sub)).ok).toBe(true);
  expect(mocks.user.update).toHaveBeenCalledTimes(1);
});

it("surfaces recovery database failures without signing in or creating another account", async () => {
  mocks.user.findUnique.mockResolvedValue({ ...user, email: "owner@gmail.com", passwordHash: "local-hash" });
  mocks.user.update.mockRejectedValue(new Error("Recovery unavailable"));
  await expect(resolveGoogleAccount({ ...profile, email: "owner@gmail.com" }, profile.sub)).rejects.toThrow("Recovery unavailable");
  expect(mocks.user.create).not.toHaveBeenCalled();
});

it("rejects a case-insensitive database match for a different provider identifier", async () => {
  mocks.googleAccount.findUnique.mockResolvedValue({ id: profile.sub.toUpperCase(), user });
  await expect(resolveGoogleAccount(profile, profile.sub)).rejects.toThrow("does not match");
  expect(mocks.user.create).not.toHaveBeenCalled();
});

it("surfaces unexpected database failures", async () => {
  mocks.user.create.mockRejectedValue(new Error("Database unavailable"));
  await expect(resolveGoogleAccount(profile, profile.sub)).rejects.toThrow("Database unavailable");
});

it("connects a verified matching Google identity without changing the existing user", async () => {
  mocks.user.findUnique.mockResolvedValue({ ...user, passwordHash: "local-hash" });
  expect(await linkGoogleAccount(profile, profile.sub, { userId: user.id, authVersion: 0 })).toEqual({ ok: true, user });
  expect(mocks.googleAccount.create).toHaveBeenCalledWith({ data: { id: profile.sub, userId: user.id } });
  expect(mocks.user.create).not.toHaveBeenCalled();
  expect(mocks.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
});

it.each([
  [{ ...user, passwordHash: "local-hash", authVersion: 1 }, "GoogleLinkExpired"],
  [{ ...user, passwordHash: null }, "GoogleLinkExpired"],
  [{ ...user, passwordHash: "local-hash", email: "other@example.com" }, "GoogleLinkEmailMismatch"],
])("rejects stale authorization, Google-only accounts and mismatching email", async (owner, error) => {
  mocks.user.findUnique.mockResolvedValue(owner);
  expect(await linkGoogleAccount(profile, profile.sub, { userId: user.id, authVersion: 0 })).toEqual({ ok: false, error });
  expect(mocks.googleAccount.create).not.toHaveBeenCalled();
});

it("never moves a Google identity owned by another landlord", async () => {
  mocks.user.findUnique.mockResolvedValue({ ...user, passwordHash: "local-hash" });
  mocks.googleAccount.findUnique.mockResolvedValue({ id: profile.sub, userId: "another-owner" });
  expect(await linkGoogleAccount(profile, profile.sub, { userId: user.id, authVersion: 0 })).toEqual({ ok: false, error: "GoogleLinkConflict" });
  expect(mocks.googleAccount.create).not.toHaveBeenCalled();
});

it("does not replace a different Google identity already connected to the landlord", async () => {
  mocks.user.findUnique.mockResolvedValue({ ...user, passwordHash: "local-hash" });
  mocks.googleAccount.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "another-google", userId: user.id });
  expect(await linkGoogleAccount(profile, profile.sub, { userId: user.id, authVersion: 0 })).toEqual({ ok: false, error: "GoogleLinkConflict" });
  expect(mocks.googleAccount.create).not.toHaveBeenCalled();
});

it("retries serialization conflicts and treats an existing identical connection as success", async () => {
  mocks.user.findUnique.mockResolvedValue({ ...user, passwordHash: "local-hash" });
  mocks.$transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Retry", { code: "P2034", clientVersion: "6.19.3" }));
  mocks.googleAccount.findUnique.mockResolvedValue({ id: profile.sub, userId: user.id });
  expect(await linkGoogleAccount(profile, profile.sub, { userId: user.id, authVersion: 0 })).toEqual({ ok: true, user });
  expect(mocks.$transaction).toHaveBeenCalledTimes(2);
  expect(mocks.googleAccount.create).not.toHaveBeenCalled();
});
