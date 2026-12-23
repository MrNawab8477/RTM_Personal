import { Prisma } from "@prisma/client";
import { outstanding } from "./money";
import { electricityCharge } from "./electricity";

type MonthlyInvoice = {
  period: string;
  amount: Prisma.Decimal;
  electricityUnits?: number;
  payments: { amount: Prisma.Decimal }[];
};

export function tenantMonths(invoices: MonthlyInvoice[]) {
  const months = new Map<string, { period: string; invoiced: Prisma.Decimal; electricity: Prisma.Decimal; paid: Prisma.Decimal; balance: Prisma.Decimal }>();
  for (const invoice of invoices) {
    const month = months.get(invoice.period) ?? {
      period: invoice.period, invoiced: new Prisma.Decimal(0),
      paid: new Prisma.Decimal(0), balance: new Prisma.Decimal(0), electricity: new Prisma.Decimal(0),
    };
    const balance = outstanding(invoice.amount, invoice.payments);
    month.invoiced = month.invoiced.plus(invoice.amount);
    month.electricity = month.electricity.plus(electricityCharge(invoice.electricityUnits ?? 0));
    month.paid = month.paid.plus(invoice.amount.minus(balance));
    month.balance = month.balance.plus(balance);
    months.set(invoice.period, month);
  }
  return [...months.values()].sort((a, b) => b.period.localeCompare(a.period));
}
