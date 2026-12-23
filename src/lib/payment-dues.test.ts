import { expect, it } from "vitest";
import { tenantPaymentDues } from "./payment-dues";

const invoices = [
  { tenantId: "a", period: "2026-11", balance: "100.10", propertyUnit: "PG / Room 1" },
  { tenantId: "a", period: "2026-11", balance: "50.20", propertyUnit: "PG / Room 2" },
  { tenantId: "a", period: "2026-12", balance: "70.00", propertyUnit: "PG / Room 1" },
  { tenantId: "a", period: "2026-10", balance: "0.00", propertyUnit: "PG / Room 1" },
  { tenantId: "b", period: "2026-11", balance: "1000.00", propertyUnit: "PG / Room 1" },
];

it("shows every unpaid month and exact total for the selected tenant only", () => {
  const dues = tenantPaymentDues(invoices, "a");
  expect(dues.total.toFixed(2)).toBe("220.30");
  expect(dues.months.map((month) => [month.period, month.balance.toFixed(2)])).toEqual([["2026-11", "150.30"], ["2026-12", "70.00"]]);
  expect([...dues.months[0].properties]).toEqual(["PG / Room 1", "PG / Room 2"]);
});

it("shows no payable months when the tenant has no outstanding invoices", () => {
  const dues = tenantPaymentDues(invoices, "missing");
  expect(dues.total.toFixed(2)).toBe("0.00");
  expect(dues.months).toEqual([]);
});
