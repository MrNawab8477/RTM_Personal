import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { formatMoney, invoiceStatus, outstanding, parseMoney } from "./money";
import { dueDateForPeriod, parseDate } from "./dates";

describe("rent calculations", () => {
  it("tracks multiple partial payments without floating-point rounding", () => {
    const amount = parseMoney("100.00");
    const balance = outstanding(amount, [{ amount: parseMoney("20.10") }, { amount: parseMoney("0.20") }]);
    expect(balance.toFixed(2)).toBe("79.70");
    expect(invoiceStatus(balance, amount, parseDate("2026-03-15"), parseDate("2026-03-14"))).toBe("Partially paid");
  });

  it("marks unpaid balances overdue only after the due date and paid balances paid", () => {
    const amount = parseMoney("100");
    const due = parseDate("2026-03-15");
    expect(invoiceStatus(amount, amount, due, due)).toBe("Unpaid");
    expect(invoiceStatus(amount, amount, due, parseDate("2026-03-16"))).toBe("Overdue");
    expect(invoiceStatus(new Prisma.Decimal(0), amount, due, parseDate("2026-03-16"))).toBe("Paid");
  });

  it("rejects amounts with excess precision and preserves large values when formatting", () => {
    expect(() => parseMoney("1.001")).toThrow();
    expect(() => parseMoney("-1")).toThrow();
    expect(formatMoney(parseMoney("99999999999999999.99"), "USD")).toContain("99.99");
    expect(formatMoney(new Prisma.Decimal("-0.50"), "USD")).toContain("0.50");
  });

  it("clamps due dates to the last day of the billing month", () => {
    expect(dueDateForPeriod("2024-02", 31).toISOString()).toBe("2024-02-29T00:00:00.000Z");
    expect(dueDateForPeriod("2025-02", 31).toISOString()).toBe("2025-02-28T00:00:00.000Z");
    expect(() => parseDate("2025-02-29")).toThrow();
  });
});
