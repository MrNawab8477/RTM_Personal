import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(), transaction: vi.fn(),
  invoice: { findFirst: vi.fn(), update: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db: { $transaction: mocks.transaction } }));
vi.mock("@/lib/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));
import { saveElectricity } from "./actions";

function form(currentReading: string, previousReading = "100") {
  const data = new FormData();
  data.set("invoiceId", "invoice-1");
  data.set("previousReading", previousReading);
  data.set("currentReading", currentReading);
  return data;
}

const unbilledInvoice = {
  id: "invoice-1", period: "2026-12", lease: { tenantId: "tenant-1" },
  amount: new Prisma.Decimal("1500"), electricityUnits: 0,
  electricityPreviousReading: null, electricityCurrentReading: null, payments: [],
};

describe("electricity action", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireUser.mockResolvedValue({ id: "owner-1", currency: "INR" });
    mocks.transaction.mockImplementation(async (callback) => callback({ invoice: mocks.invoice }));
    mocks.invoice.findFirst.mockResolvedValue(null);
  });
  it("updates a landlord-owned invoice total and units atomically", async () => {
    mocks.invoice.findFirst.mockResolvedValueOnce(unbilledInvoice);
    await expect(saveElectricity(form("125"))).rejects.toThrow("&success=");
    expect(mocks.invoice.findFirst).toHaveBeenNthCalledWith(1, { where: { id: "invoice-1", ownerId: "owner-1" }, include: { payments: true, lease: { select: { tenantId: true } } } });
    const update = mocks.invoice.update.mock.calls[0][0];
    expect(update.data.amount.toFixed(2)).toBe("1700.00");
    expect(update.data.electricityUnits).toBe(25);
    expect(update.data.electricityPreviousReading).toBe(100);
    expect(update.data.electricityCurrentReading).toBe(125);
  });
  it("prevents reducing a bill below recorded payments", async () => {
    mocks.invoice.findFirst.mockResolvedValueOnce({ ...unbilledInvoice, amount: new Prisma.Decimal("1700"), electricityUnits: 25, payments: [{ amount: new Prisma.Decimal("1600") }] });
    await expect(saveElectricity(form("100"))).rejects.toThrow("revised%20bill%20cannot%20be%20less");
    expect(mocks.invoice.update).not.toHaveBeenCalled();
  });
  it("rejects invoices outside the account", async () => {
    mocks.invoice.findFirst.mockResolvedValue(null);
    await expect(saveElectricity(form("125"))).rejects.toThrow("Invoice%20not%20found");
    expect(mocks.invoice.update).not.toHaveBeenCalled();
  });
  it("rejects fractional units and non-INR accounts", async () => {
    await expect(saveElectricity(form("1.5"))).rejects.toThrow("whole%20meter%20readings");
    expect(mocks.transaction).not.toHaveBeenCalled();
    mocks.requireUser.mockResolvedValue({ id: "owner-1", currency: "USD" });
    await expect(saveElectricity(form("125"))).rejects.toThrow("INR%20accounts");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("rejects a backwards reading before changing any invoice", async () => {
    await expect(saveElectricity(form("99"))).rejects.toThrow("Current%20reading%20must%20be");
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it.each([
    { currentReading: "125", units: 25, amount: "1700.00" },
    { currentReading: "150", units: 50, amount: "1900.00" },
    { currentReading: "110", units: 10, amount: "1580.00" },
  ])("corrects billed current reading $currentReading without duplicating its charge", async ({ currentReading, units, amount }) => {
    mocks.invoice.findFirst.mockResolvedValueOnce({
      ...unbilledInvoice, amount: new Prisma.Decimal("1700"), electricityUnits: 25,
      electricityPreviousReading: 100, electricityCurrentReading: 125,
    });
    await expect(saveElectricity(form(currentReading))).rejects.toThrow("&success=");
    const update = mocks.invoice.update.mock.calls[0][0];
    expect(update.data.electricityPreviousReading).toBe(100);
    expect(update.data.electricityCurrentReading).toBe(Number(currentReading));
    expect(update.data.electricityUnits).toBe(units);
    expect(update.data.amount.toFixed(2)).toBe(amount);
    expect(mocks.invoice.findFirst).toHaveBeenCalledTimes(1);
  });
  it("rejects tampering with an existing bill's original previous reading", async () => {
    mocks.invoice.findFirst.mockResolvedValueOnce({
      ...unbilledInvoice, amount: new Prisma.Decimal("1700"), electricityUnits: 25,
      electricityPreviousReading: 100, electricityCurrentReading: 125,
    });
    await expect(saveElectricity(form("150", "125"))).rejects.toThrow("Previous%20reading%20no%20longer%20matches");
    expect(mocks.invoice.update).not.toHaveBeenCalled();
  });
  it("rejects a correction that reduces the total below recorded payments", async () => {
    mocks.invoice.findFirst.mockResolvedValueOnce({
      ...unbilledInvoice, amount: new Prisma.Decimal("1700"), electricityUnits: 25,
      electricityPreviousReading: 100, electricityCurrentReading: 125,
      payments: [{ amount: new Prisma.Decimal("1600") }],
    });
    await expect(saveElectricity(form("110"))).rejects.toThrow("revised%20bill%20cannot%20be%20less");
    expect(mocks.invoice.update).not.toHaveBeenCalled();
  });
  it("rejects tampering with the carried-forward previous reading", async () => {
    mocks.invoice.findFirst.mockResolvedValueOnce(unbilledInvoice).mockResolvedValueOnce({ electricityCurrentReading: 125 });
    await expect(saveElectricity(form("145"))).rejects.toThrow("Previous%20reading%20no%20longer%20matches");
    expect(mocks.invoice.findFirst).toHaveBeenNthCalledWith(2, {
      where: { ownerId: "owner-1", lease: { tenantId: "tenant-1" }, period: { lt: "2026-12" }, electricityCurrentReading: { not: null } },
      orderBy: [{ period: "desc" }, { dueDate: "desc" }, { createdAt: "desc" }],
      select: { electricityCurrentReading: true },
    });
    expect(mocks.invoice.update).not.toHaveBeenCalled();
  });
  it.each([
    { previousReading: "125", currentReading: "145", units: 20, amount: "1660.00" },
    { previousReading: "0", currentReading: "25", units: 25, amount: "1700.00" },
    { previousReading: "125", currentReading: "125", units: 0, amount: "1500.00" },
  ])(
    "uses previous reading $previousReading to bill current reading $currentReading",
    async ({ previousReading, currentReading, units, amount }) => {
      mocks.invoice.findFirst.mockResolvedValueOnce(unbilledInvoice).mockResolvedValueOnce({ electricityCurrentReading: Number(previousReading) });
      await expect(saveElectricity(form(currentReading, previousReading))).rejects.toThrow("&success=");
      const update = mocks.invoice.update.mock.calls[0][0];
      expect(update.data.amount.toFixed(2)).toBe(amount);
      expect(update.data.electricityUnits).toBe(units);
      expect(update.data.electricityPreviousReading).toBe(Number(previousReading));
      expect(update.data.electricityCurrentReading).toBe(Number(currentReading));
    },
  );
  it("allows correcting a billed zero-consumption invoice from its locked zero baseline", async () => {
    mocks.invoice.findFirst.mockResolvedValueOnce({ ...unbilledInvoice, electricityPreviousReading: 0, electricityCurrentReading: 0 });
    await expect(saveElectricity(form("25", "0"))).rejects.toThrow("&success=");
    expect(mocks.invoice.update.mock.calls[0][0].data.amount.toFixed(2)).toBe("1700.00");
  });
});
