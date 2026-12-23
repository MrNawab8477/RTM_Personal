import { Prisma } from "@prisma/client";
import { outstanding } from "./money";

type LeaseInvoices = {
  invoices: { amount: Prisma.Decimal; payments: { amount: Prisma.Decimal }[] }[];
};

export function tenantOutstanding(leases: LeaseInvoices[]) {
  return leases.flatMap((lease) => lease.invoices)
    .reduce((total, invoice) => total.plus(outstanding(invoice.amount, invoice.payments)), new Prisma.Decimal(0));
}
