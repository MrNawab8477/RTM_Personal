import { compare, getRounds } from "bcryptjs";
import { beforeEach, expect, it, vi } from "vitest";
import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";

const mocks = vi.hoisted(() => ({ findUnique: vi.fn(), updateMany: vi.fn(), disconnect: vi.fn() }));
vi.mock("@prisma/client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@prisma/client")>(),
  PrismaClient: class {
    user = { findUnique: mocks.findUnique, updateMany: mocks.updateMany };
    $disconnect = mocks.disconnect;
  },
}));
import { resetAccountPassword } from "./recover-account.mjs";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findUnique.mockResolvedValue({ id: "owner", authVersion: 2, passwordHash: "old-hash" });
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

it("resets only the specified password account and invalidates old recovery methods and sessions", async () => {
  await resetAccountPassword(" OWNER@EXAMPLE.COM ", "private-test-password");
  expect(mocks.findUnique).toHaveBeenCalledWith({
    where: { email: "owner@example.com" }, select: { id: true, authVersion: true, passwordHash: true },
  });
  const query = mocks.updateMany.mock.calls[0][0];
  expect(query.where).toEqual({ id: "owner", email: "owner@example.com", authVersion: 2, passwordHash: "old-hash" });
  expect(query.data).toEqual({
    passwordHash: expect.any(String), recoveryAnswer1Hash: null, recoveryAnswer2Hash: null, authVersion: { increment: 1 },
  });
  expect(await compare("private-test-password", query.data.passwordHash)).toBe(true);
  expect(getRounds(query.data.passwordHash)).toBe(12);
  expect(mocks.disconnect).toHaveBeenCalledOnce();
});

it.each([
  ["invalid-email", "valid-test-password"],
  ["owner@example.com", "short"],
  ["owner@example.com", "\u00e9".repeat(37)],
])("rejects invalid input before accessing the database", async (email, password) => {
  await expect(resetAccountPassword(email, password)).rejects.toThrow();
  expect(mocks.findUnique).not.toHaveBeenCalled();
  expect(mocks.updateMany).not.toHaveBeenCalled();
});

it.each([null, { id: "owner", passwordHash: null }])("does not create accounts or add passwords to Google-only accounts", async (user) => {
  mocks.findUnique.mockResolvedValue(user);
  await expect(resetAccountPassword("owner@example.com", "valid-test-password")).rejects.toThrow("No changes were made");
  expect(mocks.updateMany).not.toHaveBeenCalled();
  expect(mocks.disconnect).toHaveBeenCalledOnce();
});

it("accepts a password at the 72-byte boundary and reports concurrent changes", async () => {
  mocks.updateMany.mockResolvedValue({ count: 0 });
  await expect(resetAccountPassword("owner@example.com", "a".repeat(72))).rejects.toThrow("account changed");
  expect(mocks.updateMany).toHaveBeenCalledOnce();
  expect(mocks.disconnect).toHaveBeenCalledOnce();
});

it("propagates database failures and closes the connection", async () => {
  mocks.updateMany.mockRejectedValue(new Error("Database unavailable"));
  await expect(resetAccountPassword("owner@example.com", "valid-test-password")).rejects.toThrow("Database unavailable");
  expect(mocks.disconnect).toHaveBeenCalledOnce();
});

it("shows command help without requesting credentials or accessing the database", () => {
  const output = execFileSync(process.execPath, [resolve("scripts\\recover-account.mjs"), "--help"], { encoding: "utf8" });
  expect(output).toContain("Passwords are entered privately");
});

it("refuses non-interactive password input instead of resetting the account", () => {
  expect(() => execFileSync(process.execPath, [resolve("scripts\\recover-account.mjs"), "--email", "owner@example.com"], { encoding: "utf8", stdio: "pipe" }))
    .toThrow("Run recovery interactively");
});

it.each([false, true])("hides terminal password input and safely rejects mismatch or cancellation", async (cancel) => {
  const script = resolve("scripts\\recover-account.mjs");
  const terminalMock = "Object.defineProperty(process.stdin,'isTTY',{value:true}); Object.defineProperty(process.stdout,'isTTY',{value:true}); import(require('node:url').pathToFileURL(process.argv[1]).href);";
  const child = spawn(process.execPath, ["-e", terminalMock, script, "--email", "owner@example.com"], { stdio: "pipe" });
  let output = "";
  let error = "";
  let firstSent = false;
  let secondSent = false;
  const firstPassword = "private-first-test-password";
  const secondPassword = "private-different-test-password";
  child.stdout.on("data", (chunk) => {
    output += chunk.toString();
    if (!firstSent && output.includes("New password (hidden):")) {
      firstSent = true;
      child.stdin.write(cancel ? "\u0003" : `${firstPassword}\r`);
    }
    if (!cancel && !secondSent && output.includes("Confirm new password (hidden):")) {
      secondSent = true;
      child.stdin.end(`${secondPassword}\r`);
    }
  });
  child.stderr.on("data", (chunk) => { error += chunk.toString(); });
  const code = await new Promise<number | null>((resolveExit, reject) => {
    child.once("error", reject);
    child.once("close", resolveExit);
  });
  expect(code).toBe(cancel ? 130 : 1);
  expect(error).toContain(cancel ? "Recovery cancelled" : "Passwords do not match");
  expect(output + error).not.toContain(firstPassword);
  expect(output + error).not.toContain(secondPassword);
  expect(output).not.toContain("Password reset successfully");
});
