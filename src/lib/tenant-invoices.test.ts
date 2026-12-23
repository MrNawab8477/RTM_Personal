import { describe, expect, it } from "vitest";
import { groupTenantInvoices, type TenantInvoiceRecord } from "./tenant-invoices";

const invoices: TenantInvoiceRecord[] = [
  { id: "1", tenantId: "a", tenantName: "Alex", propertyUnit: "PG / Room", period: "2026-12", dueDate: "2026-12-01", amount: "100.00", balance: "79.70", status: "Overdue", electricityUnits: 0, electricityPreviousReading: null, electricityCurrentReading: null },
  { id: "2", tenantId: "a", tenantName: "Alex", propertyUnit: "PG / Room", period: "2027-01", dueDate: "2027-01-01", amount: "50.20", balance: "50.20", status: "Unpaid", electricityUnits: 0, electricityPreviousReading: null, electricityCurrentReading: null },
  { id: "3", tenantId: "b", tenantName: "Alex", propertyUnit: "PG / Room", period: "2026-12", dueDate: "2026-12-01", amount: "10.00", balance: "0.00", status: "Paid", electricityUnits: 0, electricityPreviousReading: null, electricityCurrentReading: null },
];
const empty = { search: "", facets: {}, from: "", to: "" };

describe("expandable tenant invoices", () => {
  it("groups by tenant id rather than name and adds partial payments exactly", () => {
    const groups = groupTenantInvoices(invoices, empty);
    expect(groups).toHaveLength(2);
    expect(groups[0].invoices.map((invoice) => invoice.id)).toEqual(["1", "2"]);
    expect(groups[0].amount.toFixed(2)).toBe("150.20");
    expect(groups[0].balance.toFixed(2)).toBe("129.90");
    expect(groups[0].paid.toFixed(2)).toBe("20.30");
  });
  it("filters details before grouping and totaling", () => {
    const groups = groupTenantInvoices(invoices, { ...empty, facets: { 2: "Dec 2026", 6: "Overdue" }, from: "2026-12-01", to: "2026-12-01" });
    expect(groups).toHaveLength(1);
    expect(groups[0].invoices).toHaveLength(1);
    expect(groups[0].balance.toFixed(2)).toBe("79.70");
    expect(groupTenantInvoices(invoices, { ...empty, search: "absent" })).toEqual([]);
  });
});
