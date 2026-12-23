import { Prisma } from "@prisma/client";
import { db } from "./db";
import { dateText, dueDateForPeriod, indiaDate } from "./dates";

type LeaseForInvoice = {
  id: string;
  ownerId: string;
  startDate: Date;
  endDate: Date;
  dueDay: number;
  monthlyRent: Prisma.Decimal;
};

const stateName = "monthly-invoices-v1";

export function* leaseDueDates(lease: LeaseForInvoice, through: Date) {
  const last = lease.endDate < through ? lease.endDate : through;
  let year = lease.startDate.getUTCFullYear();
  let month = lease.startDate.getUTCMonth() + 1;
  while (year < last.getUTCFullYear() || (year === last.getUTCFullYear() && month <= last.getUTCMonth() + 1)) {
    const period = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
    const dueDate = dueDateForPeriod(period, lease.dueDay);
    if (dueDate >= lease.startDate && dueDate <= last) yield { period, dueDate };
    if (++month === 13) { month = 1; year++; }
  }
}

async function createInvoice(lease: LeaseForInvoice, period: string, dueDate: Date) {
  try {
    return await db.$transaction(async (tx) => {
      const current = await tx.lease.findUnique({ where: { id: lease.id } });
      if (!current || current.ownerId !== lease.ownerId ||
          dueDateForPeriod(period, current.dueDay).getTime() !== dueDate.getTime() ||
          dueDate < current.startDate || dueDate > current.endDate) return false;
      await tx.invoice.create({ data: {
        ownerId: current.ownerId, leaseId: current.id, period, dueDate, amount: current.monthlyRent,
      } });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await db.invoice.findUnique({ where: { leaseId_period: { leaseId: lease.id, period } }, select: { id: true } });
      if (existing) return false;
    }
    throw error;
  }
}

export async function generateCurrentMonthDueInvoices(ownerId: string, now: Date) {
  const today = indiaDate(now);
  const period = dateText(today).slice(0, 7);
  const monthStart = new Date(`${period}-01T00:00:00.000Z`);
  const leases = await db.lease.findMany({
    where: { ownerId, startDate: { lte: today }, endDate: { gte: monthStart } },
  });
  let created = 0;
  for (const lease of leases) {
    const dueDate = dueDateForPeriod(period, lease.dueDay);
    if (dueDate <= today && dueDate >= lease.startDate && dueDate <= lease.endDate) {
      if (await createInvoice(lease, period, dueDate)) created++;
    }
  }
  return created;
}

export async function generateDueInvoices(now: Date) {
  const state = await db.automationState.upsert({
    where: { name: stateName },
    create: { name: stateName, enabledAt: now },
    update: {},
  });
  if (!state.backfillCompleted) {
    const leases = await db.lease.findMany({ where: { createdAt: { lte: state.enabledAt } } });
    const cutoff = indiaDate(state.enabledAt);
    for (const lease of leases) {
      for (const { period, dueDate } of leaseDueDates(lease, cutoff)) await createInvoice(lease, period, dueDate);
    }
    await db.automationState.update({ where: { name: stateName }, data: { backfillCompleted: true } });
  }

  const today = indiaDate(now);
  const period = dateText(today).slice(0, 7);
  const leases = await db.lease.findMany({ where: { startDate: { lte: today }, endDate: { gte: today } } });
  for (const lease of leases) {
    const dueDate = dueDateForPeriod(period, lease.dueDay);
    if (dueDate.getTime() === today.getTime()) await createInvoice(lease, period, dueDate);
  }
}
