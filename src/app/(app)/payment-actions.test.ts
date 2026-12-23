import { Prisma } from "@prisma/client";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(), transaction: vi.fn(), tenant: { findFirst: vi.fn() },
  invoice: { findMany: vi.fn() }, payment: { create: vi.fn() },
}));
vi.mock("@/lib/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/db", () => ({ db: { $transaction: mocks.transaction } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));
import { addPayment } from "./actions";

function form(amount: string, period = "2026-11") {
  const data = new FormData();
  for (const [key, value] of Object.entries({ tenantId: "tenant-1", period, amount, paidAt: "2026-12-23", method: "Cash" })) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireUser.mockResolvedValue({ id: "owner-1" });
  mocks.tenant.findFirst.mockResolvedValue({ id: "tenant-1" });
  mocks.invoice.findMany.mockResolvedValue([
    { id: "paid", amount: new Prisma.Decimal("20"), payments: [{ amount: new Prisma.Decimal("20") }] },
    { id: "oldest", amount: new Prisma.Decimal("100.10"), payments: [{ amount: new Prisma.Decimal("20.10") }] },
    { id: "newer", amount: new Prisma.Decimal("50.20"), payments: [] },
  ]);
  mocks.transaction.mockImplementation(async (callback) => callback({ tenant: mocks.tenant, invoice: mocks.invoice, payment: mocks.payment }));
});

it("allocates payment oldest-first within the selected tenant and month, using exact decimals", async () => {
  await expect(addPayment(form("100.10"))).rejects.toThrow("across%202%20invoices");
  expect(mocks.tenant.findFirst).toHaveBeenCalledWith({ where: { id: "tenant-1", ownerId: "owner-1" }, select: { id: true } });
  expect(mocks.invoice.findMany).toHaveBeenCalledWith({
    where: { ownerId: "owner-1", lease: { tenantId: "tenant-1" }, period: "2026-11" },
    include: { payments: true }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  expect(mocks.payment.create.mock.calls.map(([call]) => [call.data.invoiceId, call.data.amount.toFixed(2)])).toEqual([["oldest", "80.00"], ["newer", "20.10"]]);
  expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
});

it("keeps a partial payment on the oldest invoice when it covers the amount", async () => {
  await expect(addPayment(form("75"))).rejects.toThrow("&success=");
  expect(mocks.payment.create).toHaveBeenCalledTimes(1);
  expect(mocks.payment.create.mock.calls[0][0].data.amount.toFixed(2)).toBe("75.00");
});

it("rejects payment above the selected month's dues before allocating anything", async () => {
  await expect(addPayment(form("130.21"))).rejects.toThrow("selected%20billing%20month");
  expect(mocks.payment.create).not.toHaveBeenCalled();
});

it("rejects tenants outside the landlord's account", async () => {
  mocks.tenant.findFirst.mockResolvedValue(null);
  await expect(addPayment(form("10"))).rejects.toThrow("Tenant%20not%20found");
  expect(mocks.invoice.findMany).not.toHaveBeenCalled();
  expect(mocks.payment.create).not.toHaveBeenCalled();
});

it("rejects a month with no outstanding invoices", async () => {
  mocks.invoice.findMany.mockResolvedValue([]);
  await expect(addPayment(form("10"))).rejects.toThrow("No%20outstanding%20invoices");
  expect(mocks.payment.create).not.toHaveBeenCalled();
});

it("rejects an invalid billing month", async () => {
  await expect(addPayment(form("10", "2026-13"))).rejects.toThrow("valid%20billing%20month");
  expect(mocks.transaction).not.toHaveBeenCalled();
});
