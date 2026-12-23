import { Prisma } from "@prisma/client";
import { displayDate, displayMonth, parseDate } from "./dates";
import { matchesTableFilters, type FilterValues } from "./table-filters";
import "./money";

export type TenantInvoiceRecord = {
  id: string; tenantId: string; tenantName: string; propertyUnit: string;
  period: string; dueDate: string; amount: string; balance: string; status: string;
  electricityUnits: number;
  electricityPreviousReading: number | null; electricityCurrentReading: number | null;
};

export function invoiceFilterRow(invoice: TenantInvoiceRecord) {
  const values = [invoice.tenantName, invoice.propertyUnit, displayMonth(invoice.period), displayDate(parseDate(invoice.dueDate)), invoice.amount, invoice.balance, invoice.status];
  return { values, text: `${values.join(" ")} ${invoice.period} ${invoice.dueDate}`, from: invoice.dueDate, to: invoice.dueDate };
}

export function groupTenantInvoices(invoices: TenantInvoiceRecord[], filters: FilterValues) {
  const groups = new Map<string, {
    tenantId: string; tenantName: string; invoices: TenantInvoiceRecord[];
    amount: Prisma.Decimal; balance: Prisma.Decimal; paid: Prisma.Decimal;
  }>();
  for (const invoice of invoices) {
    if (!matchesTableFilters(invoiceFilterRow(invoice), filters)) continue;
    const group = groups.get(invoice.tenantId) ?? {
      tenantId: invoice.tenantId, tenantName: invoice.tenantName, invoices: [],
      amount: new Prisma.Decimal(0), balance: new Prisma.Decimal(0), paid: new Prisma.Decimal(0),
    };
    group.invoices.push(invoice);
    group.amount = group.amount.plus(invoice.amount);
    group.balance = group.balance.plus(invoice.balance);
    group.paid = group.amount.minus(group.balance);
    groups.set(invoice.tenantId, group);
  }
  return [...groups.values()];
}
