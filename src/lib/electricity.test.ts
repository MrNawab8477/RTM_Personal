import { describe, expect, it } from "vitest";
import { electricityCharge, electricityReadingsSchema, invoiceWithElectricity, latestElectricityReading } from "./electricity";
import { parseMoney, outstanding } from "./money";

describe("electricity billing", () => {
  it("charges eight rupees per whole unit without duplicating repeat saves", () => {
    const total = invoiceWithElectricity(parseMoney("1500.00"), 0, 25);
    expect(electricityCharge(25).toFixed(2)).toBe("200.00");
    expect(total.toFixed(2)).toBe("1700.00");
    expect(invoiceWithElectricity(total, 25, 25).toFixed(2)).toBe("1700.00");
    expect(invoiceWithElectricity(total, 25, 10).toFixed(2)).toBe("1580.00");
  });
  it("includes electricity in partial-payment balances", () => {
    const total = invoiceWithElectricity(parseMoney("1500.00"), 0, 25);
    expect(outstanding(total, [{ amount: parseMoney("1000.10") }]).toFixed(2)).toBe("699.90");
  });
  it("rejects fractional or negative units", () => {
    expect(() => electricityCharge(1.5)).toThrow();
    expect(() => electricityCharge(-1)).toThrow();
  });
  it("derives consumption from meter readings, including zero consumption", () => {
    expect(electricityReadingsSchema.parse({ previousReading: "100", currentReading: "125" })).toEqual({
      previousReading: 100, currentReading: 125, units: 25,
    });
    expect(electricityReadingsSchema.parse({ previousReading: "0", currentReading: "0" }).units).toBe(0);
  });
  it.each([
    ["100", "99"], ["-1", "25"], ["0", "1.5"], ["", "25"], ["0", "2147483648"],
  ])("rejects invalid meter readings (%s, %s)", (previousReading, currentReading) => {
    expect(electricityReadingsSchema.safeParse({ previousReading, currentReading }).success).toBe(false);
  });
});

describe("latest tenant meter reading", () => {
  const invoices = [
    { period: "2026-11", dueDate: new Date("2026-11-01"), createdAt: new Date("2026-12-10"), electricityCurrentReading: 125 },
    { period: "2026-12", dueDate: new Date("2026-12-01"), createdAt: new Date("2026-12-01"), electricityCurrentReading: 150 },
    { period: "2027-01", dueDate: new Date("2027-01-01"), createdAt: new Date("2026-12-11"), electricityCurrentReading: null },
  ];
  it("uses the latest recorded billing month, not save order, and skips invoices without readings", () => {
    expect(latestElectricityReading(invoices)?.electricityCurrentReading).toBe(150);
    expect(latestElectricityReading(invoices, "2026-12")?.electricityCurrentReading).toBe(125);
    expect(latestElectricityReading(invoices, "2026-11")).toBeUndefined();
  });
  it("retains a valid zero reading instead of treating it as missing", () => {
    expect(latestElectricityReading([{ ...invoices[0], electricityCurrentReading: 0 }])?.electricityCurrentReading).toBe(0);
  });
});
