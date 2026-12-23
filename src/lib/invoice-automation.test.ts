import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: {
    automationState: { upsert: vi.fn(), update: vi.fn() },
    lease: { findMany: vi.fn(), findUnique: vi.fn() },
    invoice: { create: vi.fn(), findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("./db", () => ({ db: mocks.db }));

import { generateCurrentMonthDueInvoices, generateDueInvoices, leaseDueDates } from "./invoice-automation";
import { indiaDate, parseDate } from "./dates";

const lease = {
  id: "lease-1", ownerId: "owner-1", startDate: parseDate("2026-01-15"), endDate: parseDate("2026-04-15"),
  dueDay: 10, monthlyRent: new Prisma.Decimal("100.00"),
};

describe("automatic invoices", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.db.invoice.create.mockResolvedValue({});
    mocks.db.automationState.update.mockResolvedValue({});
    mocks.db.$transaction.mockImplementation(async (callback) => callback(mocks.db));
    mocks.db.lease.findUnique.mockImplementation(async ({ where }) => {
      const batches = await Promise.all(mocks.db.lease.findMany.mock.results.map((result) => result.value));
      return batches.flat().find((item) => item.id === where.id) ?? null;
    });
  });

  it("uses the India calendar day across UTC midnight boundaries", () => {
    expect(indiaDate(new Date("2026-04-09T18:29:59Z")).toISOString()).toBe("2026-04-09T00:00:00.000Z");
    expect(indiaDate(new Date("2026-04-09T18:30:00Z")).toISOString()).toBe("2026-04-10T00:00:00.000Z");
  });

  it("backfills only due dates within the lease, including short months", () => {
    const dates = [...leaseDueDates({ ...lease, dueDay: 31 }, parseDate("2026-04-10"))];
    expect(dates.map((item) => item.dueDate.toISOString().slice(0, 10))).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
  });

  it("backfills existing leases once through the activation day and skips duplicates", async () => {
    const enabledAt = new Date("2026-03-15T00:00:00Z");
    mocks.db.automationState.upsert.mockResolvedValue({ name: "monthly-invoices-v1", enabledAt, backfillCompleted: false });
    mocks.db.lease.findMany.mockResolvedValueOnce([lease]).mockResolvedValueOnce([lease]);
    mocks.db.invoice.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" }));
    mocks.db.invoice.findUnique.mockResolvedValue({ id: "existing" });

    await generateDueInvoices(new Date("2026-04-10T00:00:00Z"));

    expect(mocks.db.lease.findMany).toHaveBeenNthCalledWith(1, { where: { createdAt: { lte: enabledAt } } });
    expect(mocks.db.invoice.create.mock.calls.map(([arg]) => arg.data.period)).toEqual(["2026-02", "2026-03", "2026-04"]);
    expect(mocks.db.automationState.update).toHaveBeenCalledWith({ where: { name: "monthly-invoices-v1" }, data: { backfillCompleted: true } });
  });

  it("generates only today's invoice after backfill, not earlier missed dates", async () => {
    mocks.db.automationState.upsert.mockResolvedValue({ enabledAt: new Date("2026-01-01T00:00:00Z"), backfillCompleted: true });
    mocks.db.lease.findMany.mockResolvedValue([lease, { ...lease, id: "other", dueDay: 9 }]);
    await generateDueInvoices(new Date("2026-04-09T18:31:00Z"));
    expect(mocks.db.invoice.create).toHaveBeenCalledTimes(1);
    expect(mocks.db.invoice.create).toHaveBeenCalledWith({ data: expect.objectContaining({ leaseId: "lease-1", period: "2026-04", dueDate: parseDate("2026-04-10") }) });
  });

  it("does not mark backfill complete when invoice creation fails", async () => {
    mocks.db.automationState.upsert.mockResolvedValue({ enabledAt: new Date("2026-03-15T00:00:00Z"), backfillCompleted: false });
    mocks.db.lease.findMany.mockResolvedValue([lease]);
    mocks.db.invoice.create.mockRejectedValue(new Error("database unavailable"));
    await expect(generateDueInvoices(new Date("2026-03-15T00:00:00Z"))).rejects.toThrow("database unavailable");
    expect(mocks.db.automationState.update).not.toHaveBeenCalled();
  });

  it("generates separate invoices for tenants sharing a unit", async () => {
    mocks.db.automationState.upsert.mockResolvedValue({ enabledAt: new Date("2026-01-01T00:00:00Z"), backfillCompleted: true });
    mocks.db.lease.findMany.mockResolvedValue([lease, { ...lease, id: "lease-2" }]);
    await generateDueInvoices(new Date("2026-04-10T00:00:00Z"));
    expect(mocks.db.invoice.create.mock.calls.map(([arg]) => arg.data.leaseId)).toEqual(["lease-1", "lease-2"]);
  });

  it("generates only the owner's missing invoices due this month through today", async () => {
    mocks.db.lease.findMany.mockResolvedValue([
      lease,
      { ...lease, id: "earlier", dueDay: 9 },
      { ...lease, id: "future", dueDay: 11 },
      { ...lease, id: "ended", dueDay: 3, endDate: parseDate("2026-04-05") },
      { ...lease, id: "after-end", dueDay: 9, endDate: parseDate("2026-04-05") },
    ]);
    mocks.db.invoice.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" }));
    mocks.db.invoice.findUnique.mockResolvedValue({ id: "existing" });
    const count = await generateCurrentMonthDueInvoices("owner-1", new Date("2026-04-10T00:00:00Z"));
    expect(mocks.db.lease.findMany).toHaveBeenCalledWith({
      where: { ownerId: "owner-1", startDate: { lte: parseDate("2026-04-10") }, endDate: { gte: parseDate("2026-04-01") } },
    });
    expect(mocks.db.invoice.create.mock.calls.map(([arg]) => arg.data.leaseId)).toEqual(["lease-1", "earlier", "ended"]);
    expect(count).toBe(2);
  });

  it("does not issue an invoice using an out-of-date due day", async () => {
    mocks.db.lease.findMany.mockResolvedValue([lease]);
    mocks.db.lease.findUnique.mockResolvedValue({ ...lease, dueDay: 11 });
    const count = await generateCurrentMonthDueInvoices("owner-1", new Date("2026-04-10T00:00:00Z"));
    expect(count).toBe(0);
    expect(mocks.db.invoice.create).not.toHaveBeenCalled();
  });

  it("uses the current rent if it changed before the invoice transaction", async () => {
    mocks.db.lease.findMany.mockResolvedValue([lease]);
    mocks.db.lease.findUnique.mockResolvedValue({ ...lease, monthlyRent: new Prisma.Decimal("250.00") });
    await generateCurrentMonthDueInvoices("owner-1", new Date("2026-04-10T00:00:00Z"));
    expect(mocks.db.invoice.create.mock.calls[0][0].data.amount.toFixed(2)).toBe("250.00");
  });
});
