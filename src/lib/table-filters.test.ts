import { describe, expect, it } from "vitest";
import { financialFilterError, matchesFinancialRecord, matchesTableFilters } from "./table-filters";

describe("table filters", () => {
  const row = { text: "Alice Lake House Paid", values: ["Alice", "Lake House", "Paid"], from: "2026-01-01", to: "2026-12-31" };
  it("combines case-insensitive search, exact facets and inclusive lease overlap", () => {
    expect(matchesTableFilters(row, { search: " ALICE ", facets: { 2: "Paid" }, from: "2026-12-31", to: "2026-12-31" })).toBe(true);
    expect(matchesTableFilters(row, { search: "Alice", facets: { 2: "Unpaid" }, from: "", to: "" })).toBe(false);
    expect(matchesTableFilters(row, { search: "", facets: {}, from: "2027-01-01", to: "" })).toBe(false);
  });
  it("returns no matches for a search with no matching data", () => {
    expect(matchesTableFilters(row, { search: "missing", facets: {}, from: "", to: "" })).toBe(false);
  });
});

describe("financial summary filters", () => {
  it("rejects invalid months and reversed or invalid date ranges", () => {
    expect(financialFilterError({ month: "2026-99" })).toBeTruthy();
    expect(financialFilterError({ from: "2026-02-30" })).toBeTruthy();
    expect(financialFilterError({ from: "2026-03-01", to: "2026-02-01" })).toBeTruthy();
    expect(financialFilterError({ month: "2026-02", from: "2026-02-01" })).toBe("");
  });
  const record = { text: "Alice Lake House", propertyId: "p1", date: "2026-02-10", month: "2026-02", status: "Paid" };
  it("matches property, month, dates and status together", () => {
    expect(matchesFinancialRecord(record, { q: "alice", property: "p1", month: "2026-02", from: "2026-02-10", to: "2026-02-10", status: "Paid" })).toBe(true);
    expect(matchesFinancialRecord(record, { property: "other" })).toBe(false);
    expect(matchesFinancialRecord(record, { month: "2026-01" })).toBe(false);
    expect(matchesFinancialRecord(record, { status: "Overdue" })).toBe(false);
  });
  it("keeps expenses under invoice status filters but still filters their dates", () => {
    expect(matchesFinancialRecord({ ...record, status: undefined }, { status: "Overdue" })).toBe(true);
    expect(matchesFinancialRecord({ ...record, status: undefined }, { from: "2026-02-11" })).toBe(false);
  });
});
