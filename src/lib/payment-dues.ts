import { Prisma } from "@prisma/client";
import type { TenantInvoiceRecord } from "./tenant-invoices";
import "./money";

export function tenantPaymentDues(invoices: Pick<TenantInvoiceRecord, "tenantId" | "period" | "balance" | "propertyUnit">[], tenantId: string) {
  const months = new Map<string, { period: string; balance: Prisma.Decimal; properties: Set<string> }>();
  let total = new Prisma.Decimal(0);
  for (const invoice of invoices) {
    if (invoice.tenantId !== tenantId) continue;
    const balance = new Prisma.Decimal(invoice.balance);
    if (balance.lte(0)) continue;
    total = total.plus(balance);
    const month = months.get(invoice.period) ?? { period: invoice.period, balance: new Prisma.Decimal(0), properties: new Set<string>() };
    month.balance = month.balance.plus(balance);
    month.properties.add(invoice.propertyUnit);
    months.set(invoice.period, month);
  }
  return { total, months: [...months.values()].sort((a, b) => a.period.localeCompare(b.period)) };
}
