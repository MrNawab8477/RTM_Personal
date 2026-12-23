import { Prisma } from "@prisma/client";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(), findUser: vi.fn(), deleteUser: vi.fn(),
  payment: vi.fn(), invoice: vi.fn(), lease: vi.fn(), tenant: vi.fn(), expense: vi.fn(),
  unit: vi.fn(), property: vi.fn(), googleAccount: vi.fn(), recoveryLimit: vi.fn(),
}));
vi.mock("./db", () => ({ db: { $transaction: mocks.transaction } }));
import { deleteOwnedAccount } from "./account";

const owner = { id: "owner", email: "owner@example.com", authVersion: 2, passwordHash: "local-hash" };
const tx = {
  user: { findUnique: mocks.findUser, deleteMany: mocks.deleteUser },
  payment: { deleteMany: mocks.payment }, invoice: { deleteMany: mocks.invoice },
  lease: { deleteMany: mocks.lease }, tenant: { deleteMany: mocks.tenant }, expense: { deleteMany: mocks.expense },
  unit: { deleteMany: mocks.unit }, property: { deleteMany: mocks.property },
  googleAccount: { deleteMany: mocks.googleAccount }, recoveryLimit: { deleteMany: mocks.recoveryLimit },
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.findUser.mockResolvedValue(owner);
  mocks.deleteUser.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation(async (work) => work(tx));
});

it("deletes only confirmed-owner records in foreign-key order inside one transaction", async () => {
  expect(await deleteOwnedAccount(owner)).toBe(true);
  expect(mocks.payment).toHaveBeenCalledWith({ where: { invoice: { ownerId: owner.id } } });
  expect(mocks.unit).toHaveBeenCalledWith({ where: { property: { ownerId: owner.id } } });
  for (const model of [mocks.invoice, mocks.lease, mocks.tenant, mocks.expense, mocks.property]) {
    expect(model).toHaveBeenCalledWith({ where: { ownerId: owner.id } });
  }
  expect(mocks.googleAccount).toHaveBeenCalledWith({ where: { userId: owner.id } });
  expect(mocks.deleteUser).toHaveBeenCalledWith({ where: { id: owner.id, authVersion: 2 } });
  expect(mocks.payment.mock.invocationCallOrder[0]).toBeLessThan(mocks.invoice.mock.invocationCallOrder[0]);
  expect(mocks.invoice.mock.invocationCallOrder[0]).toBeLessThan(mocks.lease.mock.invocationCallOrder[0]);
  expect(mocks.unit.mock.invocationCallOrder[0]).toBeLessThan(mocks.property.mock.invocationCallOrder[0]);
  expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
});

it.each([null, { ...owner, authVersion: 3 }, { ...owner, passwordHash: "new-hash" }, { ...owner, email: "changed@example.com" }])("does not delete any records after the confirmed account changes", async (current) => {
  mocks.findUser.mockResolvedValue(current);
  expect(await deleteOwnedAccount(owner)).toBe(false);
  expect(mocks.payment).not.toHaveBeenCalled();
  expect(mocks.deleteUser).not.toHaveBeenCalled();
});

it("retries serialization conflicts but propagates other failures for rollback", async () => {
  mocks.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Retry", { code: "P2034", clientVersion: "6.19.3" }));
  expect(await deleteOwnedAccount(owner)).toBe(true);
  expect(mocks.transaction).toHaveBeenCalledTimes(2);
  mocks.invoice.mockRejectedValueOnce(new Error("Foreign reference"));
  await expect(deleteOwnedAccount(owner)).rejects.toThrow("Foreign reference");
  expect(mocks.deleteUser).toHaveBeenCalledOnce();
});

it("throws rather than committing child deletion without removing the account", async () => {
  mocks.deleteUser.mockResolvedValue({ count: 0 });
  await expect(deleteOwnedAccount(owner)).rejects.toThrow("did not remove the confirmed user");
});
