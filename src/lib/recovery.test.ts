import { compare, hash } from "bcryptjs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: {
    user: { findUnique: vi.fn(), updateMany: vi.fn() },
    recoveryLimit: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("./db", () => ({ db: mocks.db }));
import { answerDigest, enrollRecovery, reserveRecoveryAttempt, resetWithAnswers } from "./recovery";

describe("question-based password recovery", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.db.$transaction.mockImplementation(async (callback) => callback(mocks.db));
    mocks.db.recoveryLimit.findUnique.mockResolvedValue(null);
    mocks.db.recoveryLimit.upsert.mockResolvedValue({});
    mocks.db.user.updateMany.mockResolvedValue({ count: 1 });
  });

  it("requires the current password before enrolling and stores only hashed answers", async () => {
    const passwordHash = await hash("current-password", 4);
    mocks.db.user.findUnique.mockResolvedValue({ id: "owner", passwordHash, authVersion: 0 });
    expect(await enrollRecovery("owner", "incorrect", "private teacher", "private place")).toBe(false);
    expect(mocks.db.user.updateMany).not.toHaveBeenCalled();
    expect(await enrollRecovery("owner", "current-password", "private teacher", "private place")).toBe(true);
    const update = mocks.db.user.updateMany.mock.calls[0][0];
    expect(update.where).toEqual({ id: "owner", passwordHash, authVersion: 0 });
    expect(await compare(answerDigest("PRIVATE   TEACHER"), update.data.recoveryAnswer1Hash)).toBe(true);
    expect(update.data.recoveryAnswer1Hash).not.toBe("private teacher");
  });

  it("does not enroll or create local passwords for Google-only accounts", async () => {
    mocks.db.user.findUnique.mockResolvedValue({
      id: "google-owner", passwordHash: null, authVersion: 0,
      recoveryAnswer1Hash: await hash(answerDigest("private teacher"), 4),
      recoveryAnswer2Hash: await hash(answerDigest("private place"), 4),
    });
    expect(await enrollRecovery("google-owner", "any-password", "private teacher", "private place")).toBe(false);
    expect(await resetWithAnswers("google@example.com", "private teacher", "private place", "new-password")).toBe(false);
    expect(mocks.db.user.updateMany).not.toHaveBeenCalled();
  });

  it("rejects incorrect answers without changing the account", async () => {
    mocks.db.user.findUnique.mockResolvedValue({
      id: "owner", recoveryAnswer1Hash: await hash(answerDigest("private teacher"), 4),
      recoveryAnswer2Hash: await hash(answerDigest("private place"), 4),
    });
    expect(await resetWithAnswers("owner@example.com", "incorrect", "private place", "new-password")).toBe(false);
    expect(mocks.db.user.updateMany).not.toHaveBeenCalled();
  });

  it("resets once, consumes recovery answers, and invalidates sessions", async () => {
    const first = await hash(answerDigest("private teacher"), 4);
    const second = await hash(answerDigest("private place"), 4);
    mocks.db.user.findUnique.mockResolvedValue({ id: "owner", authVersion: 3, passwordHash: "old-hash", recoveryAnswer1Hash: first, recoveryAnswer2Hash: second });
    expect(await resetWithAnswers(" OWNER@example.com ", "PRIVATE teacher", "private place", "new-password")).toBe(true);
    const update = mocks.db.user.updateMany.mock.calls[0][0];
    expect(mocks.db.user.findUnique).toHaveBeenCalledWith({ where: { email: "owner@example.com" } });
    expect(update.where).toEqual({ id: "owner", authVersion: 3, passwordHash: "old-hash", recoveryAnswer1Hash: first, recoveryAnswer2Hash: second });
    expect(update.data).toEqual({ passwordHash: expect.any(String), recoveryAnswer1Hash: null, recoveryAnswer2Hash: null, authVersion: { increment: 1 } });
    expect(await compare("new-password", update.data.passwordHash)).toBe(true);
    mocks.db.user.updateMany.mockResolvedValue({ count: 0 });
    expect(await resetWithAnswers("owner@example.com", "private teacher", "private place", "other-password")).toBe(false);
  });

  it("stops after five attempts and permits another attempt after expiry", async () => {
    const now = new Date("2026-12-21T00:00:00Z");
    mocks.db.recoveryLimit.findUnique.mockResolvedValue({ attempts: 5, expiresAt: new Date(now.getTime() + 1) });
    expect(await reserveRecoveryAttempt("reset:owner@example.com", now)).toBe(false);
    expect(mocks.db.recoveryLimit.update).not.toHaveBeenCalled();
    mocks.db.recoveryLimit.findUnique.mockResolvedValue({ attempts: 5, expiresAt: now });
    expect(await reserveRecoveryAttempt("reset:owner@example.com", now)).toBe(true);
    expect(mocks.db.recoveryLimit.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { attempts: 1, expiresAt: new Date(now.getTime() + 15 * 60_000) },
    }));
  });

  it("does not look up or update an account after the retry limit", async () => {
    mocks.db.recoveryLimit.findUnique.mockResolvedValue({ attempts: 5, expiresAt: new Date(Date.now() + 60_000) });
    expect(await resetWithAnswers("owner@example.com", "private teacher", "private place", "new-password")).toBe(false);
    expect(mocks.db.user.findUnique).not.toHaveBeenCalled();
    expect(mocks.db.user.updateMany).not.toHaveBeenCalled();
  });

  it("applies an account-level limit even if the email has alternate spelling", async () => {
    mocks.db.recoveryLimit.findUnique.mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ attempts: 5, expiresAt: new Date(Date.now() + 60_000) });
    mocks.db.user.findUnique.mockResolvedValue({ id: "owner" });
    expect(await resetWithAnswers("alternate@example.com", "private teacher", "private place", "new-password")).toBe(false);
    expect(mocks.db.user.updateMany).not.toHaveBeenCalled();
  });
});
