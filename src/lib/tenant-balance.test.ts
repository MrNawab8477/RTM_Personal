import { describe, expect, it } from "vitest";
import { parseMoney } from "./money";
import { tenantOutstanding } from "./tenant-balance";

describe("tenant outstanding balance", () => {
  it("adds unpaid portions across leases and invoices exactly", () => {
    const balance = tenantOutstanding([
      { invoices: [{ amount: parseMoney("100.00"), payments: [{ amount: parseMoney("20.10") }] }] },
      { invoices: [{ amount: parseMoney("50.20"), payments: [{ amount: parseMoney("0.20") }] }] },
    ]);
    expect(balance.toFixed(2)).toBe("129.90");
    expect(tenantOutstanding([]).toFixed(2)).toBe("0.00");
  });
});
