import { describe, expect, it } from "vitest";
import { parseMoney } from "./money";
import { tenantMonths } from "./tenant-months";

describe("monthly tenant dues", () => {
  it("combines invoices from shared months and subtracts all partial payments exactly", () => {
    const result = tenantMonths([
      { period: "2026-01", amount: parseMoney("100.00"), payments: [{ amount: parseMoney("20.10") }, { amount: parseMoney("0.20") }] },
      { period: "2026-02", amount: parseMoney("50.00"), payments: [{ amount: parseMoney("50.00") }] },
      { period: "2026-01", amount: parseMoney("30.00"), payments: [] },
    ]);
    expect(result.map((month) => [month.period, month.invoiced.toFixed(2), month.paid.toFixed(2), month.balance.toFixed(2)]))
      .toEqual([["2026-02", "50.00", "50.00", "0.00"], ["2026-01", "130.00", "20.30", "109.70"]]);
  });

  it("does not invent invoices for missing months", () => {
    expect(tenantMonths([])).toEqual([]);
  });

  it("shows monthly electricity without adding it twice to already updated invoice totals", () => {
    const [month] = tenantMonths([
      { period: "2026-12", amount: parseMoney("180"), electricityUnits: 10, payments: [{ amount: parseMoney("50") }] },
      { period: "2026-12", amount: parseMoney("210"), electricityUnits: 20, payments: [] },
    ]);
    expect(month.electricity.toFixed(2)).toBe("240.00");
    expect(month.invoiced.toFixed(2)).toBe("390.00");
    expect(month.balance.toFixed(2)).toBe("340.00");
  });
});
