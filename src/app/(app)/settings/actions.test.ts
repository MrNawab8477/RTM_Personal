import { hash } from "bcryptjs";
import { beforeEach, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(), reserveRecoveryAttempt: vi.fn(), authorizeGoogleLink: vi.fn(),
  updateMany: vi.fn(), revalidatePath: vi.fn(),
  deleteOwnedAccount: vi.fn(), getServerSession: vi.fn(),
}));
vi.mock("@/lib/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/auth", () => ({ googleAuthConfigured: true, authOptions: {} }));
vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("@/lib/account", () => ({ deleteOwnedAccount: mocks.deleteOwnedAccount }));
vi.mock("@/lib/google-link", () => ({ authorizeGoogleLink: mocks.authorizeGoogleLink }));
vi.mock("@/lib/db", () => ({ db: { user: { updateMany: mocks.updateMany } } }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`Redirect:${path}`); } }));
vi.mock("@/lib/recovery", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/recovery")>(),
  reserveRecoveryAttempt: mocks.reserveRecoveryAttempt,
}));
import { deleteAccount, prepareGoogleLink, saveProfile } from "./actions";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.reserveRecoveryAttempt.mockResolvedValue(true);
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.deleteOwnedAccount.mockResolvedValue(true);
});

function deletionForm(email = "owner@example.com") {
  const form = new FormData();
  form.set("confirmationEmail", email);
  form.set("confirmDeletion", "on");
  return form;
}

it("requires the correct account email, consent and current password before deleting", async () => {
  const user = { id: "owner", email: "owner@example.com", authVersion: 2, passwordHash: await hash("current-password", 4) };
  mocks.requireUser.mockResolvedValue(user);
  expect((await deleteAccount(deletionForm("other@example.com"))).error).toContain("Type your account email");
  const form = deletionForm();
  form.delete("confirmDeletion");
  expect((await deleteAccount(form)).error).toContain("confirm permanent deletion");
  form.set("confirmDeletion", "on");
  form.set("currentPassword", "wrong-password");
  expect((await deleteAccount(form)).error).toContain("correct current password");
  expect(mocks.deleteOwnedAccount).not.toHaveBeenCalled();
  form.set("currentPassword", "current-password");
  form.set("userId", "another-owner");
  expect(await deleteAccount(form)).toEqual({ deleted: true });
  expect(mocks.deleteOwnedAccount).toHaveBeenCalledWith(user);
  expect(mocks.getServerSession).not.toHaveBeenCalled();
});

it.each([0, 300000, 300001, -1])("enforces the five-minute Google sign-in window for Google-only deletion", async (age) => {
  const now = 1800000000000;
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    mocks.requireUser.mockResolvedValue({ id: "owner", email: "owner@example.com", authVersion: 2, passwordHash: null });
    mocks.getServerSession.mockResolvedValue({ user: { id: "owner", authProvider: "google", authenticatedAt: now - age } });
    const result = await deleteAccount(deletionForm());
    if (age >= 0 && age <= 300000) {
      expect(result).toEqual({ deleted: true });
      expect(mocks.deleteOwnedAccount).toHaveBeenCalledOnce();
    } else {
      expect(result.error).toContain("Verify with Google again");
      expect(mocks.deleteOwnedAccount).not.toHaveBeenCalled();
    }
  } finally { clock.mockRestore(); }
});

it.each([null, { id: "another-owner", authProvider: "google", authenticatedAt: Date.now() }, { id: "owner", authProvider: "credentials", authenticatedAt: Date.now() }, { id: "owner", authProvider: "google" }])("rejects absent, switched, non-Google or legacy verification", async (sessionUser) => {
  mocks.requireUser.mockResolvedValue({ id: "owner", email: "owner@example.com", authVersion: 2, passwordHash: null });
  mocks.getServerSession.mockResolvedValue(sessionUser ? { user: sessionUser } : null);
  expect((await deleteAccount(deletionForm())).error).toContain("Verify with Google again");
  expect(mocks.deleteOwnedAccount).not.toHaveBeenCalled();
});

it("does not claim deletion after a rate limit, concurrent change or database failure", async () => {
  mocks.requireUser.mockResolvedValue({ id: "owner", email: "owner@example.com", authVersion: 2, passwordHash: await hash("current-password", 4) });
  const form = deletionForm();
  form.set("currentPassword", "current-password");
  mocks.reserveRecoveryAttempt.mockResolvedValueOnce(false);
  expect((await deleteAccount(form)).error).toContain("Wait 15 minutes");
  expect(mocks.deleteOwnedAccount).not.toHaveBeenCalled();
  mocks.deleteOwnedAccount.mockResolvedValueOnce(false);
  expect((await deleteAccount(form)).error).toContain("account changed");
  mocks.deleteOwnedAccount.mockRejectedValueOnce(new Error("Database unavailable"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await deleteAccount(form)).error).toContain("No partial deletion was committed");
    expect(log).toHaveBeenCalledWith("Account deletion failed", expect.any(Error));
  } finally { log.mockRestore(); }
});

function profileForm(name = "Updated Owner", email = "owner@example.com") {
  const form = new FormData();
  form.set("name", name);
  form.set("email", email);
  return form;
}

it.each(["local-hash", null])("updates only the signed-in owner's name without password confirmation", async (passwordHash) => {
  mocks.requireUser.mockResolvedValue({ id: "owner", authVersion: 2, passwordHash, email: "owner@example.com" });
  const form = profileForm("  Updated Owner  ");
  form.set("id", "another-owner");
  form.set("currency", "USD");
  await expect(saveProfile({}, form)).rejects.toThrow("Redirect:/settings?profileSaved=1");
  expect(mocks.updateMany).toHaveBeenCalledWith({
    where: { id: "owner", authVersion: 2, passwordHash, email: "owner@example.com" },
    data: { name: "Updated Owner", email: "owner@example.com" },
  });
  expect(mocks.reserveRecoveryAttempt).not.toHaveBeenCalled();
  expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
});

it("normalizes email only after confirming the current password", async () => {
  mocks.requireUser.mockResolvedValue({ id: "owner", authVersion: 2, passwordHash: await hash("current-password", 4), email: "owner@example.com" });
  const form = profileForm("Owner", "  NEW@EXAMPLE.COM  ");
  expect((await saveProfile({}, form)).error).toContain("Enter your current password");
  form.set("currentPassword", "wrong-password");
  expect((await saveProfile({}, form)).error).toContain("Check your current password");
  expect(mocks.updateMany).not.toHaveBeenCalled();
  form.set("currentPassword", "current-password");
  await expect(saveProfile({}, form)).rejects.toThrow("Redirect:/settings?profileSaved=1");
  expect(mocks.reserveRecoveryAttempt).toHaveBeenCalledWith("profile-email:owner");
  expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { name: "Owner", email: "new@example.com" } }));
});

it("rejects Google-only email changes and rate-limited password confirmations", async () => {
  mocks.requireUser.mockResolvedValue({ id: "owner", passwordHash: null, email: "owner@example.com" });
  const form = profileForm("Owner", "new@example.com");
  expect((await saveProfile({}, form)).error).toContain("Google-only account email cannot be changed");
  mocks.requireUser.mockResolvedValue({ id: "owner", passwordHash: await hash("current-password", 4), email: "owner@example.com" });
  mocks.reserveRecoveryAttempt.mockResolvedValue(false);
  form.set("currentPassword", "current-password");
  expect((await saveProfile({}, form)).error).toContain("wait 15 minutes");
  expect(mocks.updateMany).not.toHaveBeenCalled();
});

it.each([["   ", "owner@example.com"], ["x".repeat(101), "owner@example.com"], ["Owner", "invalid-email"], ["Owner", "a".repeat(64) + "@" + "b".repeat(63) + "." + "c".repeat(63) + "." + "d".repeat(62)]])("rejects invalid profile input without saving", async (name, email) => {
  mocks.requireUser.mockResolvedValue({ id: "owner", passwordHash: "local-hash", email: "owner@example.com" });
  expect((await saveProfile({}, profileForm(name, email))).error).toBeTruthy();
  expect(mocks.updateMany).not.toHaveBeenCalled();
});

it("accepts names and email addresses at the database length limits", async () => {
  const email = "a".repeat(64) + "@" + "b".repeat(63) + "." + "c".repeat(63) + "." + "d".repeat(61);
  mocks.requireUser.mockResolvedValue({ id: "owner", authVersion: 2, passwordHash: null, email });
  await expect(saveProfile({}, profileForm("N".repeat(100), email))).rejects.toThrow("Redirect:/settings?profileSaved=1");
  expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { name: "N".repeat(100), email } }));
});

it("reports email collisions and concurrent account changes without claiming success", async () => {
  mocks.requireUser.mockResolvedValue({ id: "owner", authVersion: 2, passwordHash: "local-hash", email: "owner@example.com" });
  mocks.updateMany.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Duplicate", { code: "P2002", clientVersion: "6.19.3" }));
  expect((await saveProfile({}, profileForm())).error).toContain("already used by another account");
  mocks.updateMany.mockResolvedValueOnce({ count: 0 });
  expect((await saveProfile({}, profileForm())).error).toContain("account changed while saving");
  expect(mocks.revalidatePath).not.toHaveBeenCalled();
});

it("logs unexpected database errors and shows a profile-save failure", async () => {
  mocks.requireUser.mockResolvedValue({ id: "owner", authVersion: 2, passwordHash: "local-hash", email: "owner@example.com" });
  mocks.updateMany.mockRejectedValue(new Error("Database unavailable"));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await saveProfile({}, profileForm())).error).toContain("Profile updates are unavailable");
    expect(log).toHaveBeenCalledWith("Profile update failed", expect.any(Error));
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  } finally { log.mockRestore(); }
});

it("requires the current password before issuing linking authorization", async () => {
  const user = { id: "owner", authVersion: 2, passwordHash: await hash("current-password", 4) };
  mocks.requireUser.mockResolvedValue(user);
  const form = new FormData();
  form.set("currentPassword", "wrong-password");
  expect((await prepareGoogleLink(form)).error).toContain("Check your password");
  expect(mocks.authorizeGoogleLink).not.toHaveBeenCalled();
  form.set("currentPassword", "current-password");
  expect(await prepareGoogleLink(form)).toEqual({});
  expect(mocks.authorizeGoogleLink).toHaveBeenCalledWith(user);
});

it("does not issue authorization after the rate limit or for Google-only accounts", async () => {
  mocks.requireUser.mockResolvedValue({ id: "owner", authVersion: 2, passwordHash: await hash("current-password", 4) });
  mocks.reserveRecoveryAttempt.mockResolvedValue(false);
  const form = new FormData();
  form.set("currentPassword", "current-password");
  expect((await prepareGoogleLink(form)).error).toContain("wait 15 minutes");
  expect(mocks.authorizeGoogleLink).not.toHaveBeenCalled();
  mocks.requireUser.mockResolvedValue({ id: "owner", passwordHash: null });
  expect((await prepareGoogleLink(form)).error).toContain("current password");
  expect(mocks.authorizeGoogleLink).not.toHaveBeenCalled();
});
