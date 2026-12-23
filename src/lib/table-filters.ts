export type FilterValues = { search: string; facets: Record<string, string>; from: string; to: string };
export type FilterRow = { text: string; values: string[]; from?: string; to?: string };

export function matchesTableFilters(row: FilterRow, filters: FilterValues) {
  if (!row.text.toLowerCase().includes(filters.search.trim().toLowerCase())) return false;
  if (Object.entries(filters.facets).some(([index, value]) => value && row.values[Number(index)] !== value)) return false;
  if (filters.from && (!row.to || row.to < filters.from)) return false;
  if (filters.to && (!row.from || row.from > filters.to)) return false;
  return true;
}

export type FinancialFilters = { q?: string; property?: string; month?: string; from?: string; to?: string; status?: string };

export function financialFilterError(filters: FinancialFilters) {
  if (filters.month && !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(filters.month)) return "Choose a valid month.";
  try {
    if (filters.from) parseDate(filters.from);
    if (filters.to) parseDate(filters.to);
  } catch {
    return "Choose valid filter dates.";
  }
  if (filters.from && filters.to && filters.from > filters.to) return "The start date must not be after the end date.";
  if (filters.status && !["Paid", "Partially paid", "Unpaid", "Overdue"].includes(filters.status)) return "Choose a valid invoice status.";
  return "";
}

export function matchesFinancialRecord(
  record: { text: string; propertyId: string; date: string; month: string; status?: string },
  filters: FinancialFilters,
) {
  return (!filters.q || record.text.toLowerCase().includes(filters.q.trim().toLowerCase())) &&
    (!filters.property || record.propertyId === filters.property) &&
    (!filters.month || record.month === filters.month) &&
    (!filters.from || record.date >= filters.from) &&
    (!filters.to || record.date <= filters.to) &&
    (!filters.status || record.status === undefined || record.status === filters.status);
}
import { parseDate } from "./dates";

