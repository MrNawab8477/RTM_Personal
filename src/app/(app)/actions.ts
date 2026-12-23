"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { displayMonth, dueDateForPeriod, parseDate } from "@/lib/dates";
import { generateCurrentMonthDueInvoices } from "@/lib/invoice-automation";
import { outstanding, parseMoney } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { electricityReadingsSchema, invoiceWithElectricity } from "@/lib/electricity";

class FormError extends Error {}

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || null);
const id = z.string().min(1).max(30);
const dueDay = z.coerce.number().int().min(1).max(31);
const tenantFields = {
  name: text(150),
  email: z.union([z.literal(""), z.string().trim().email().max(254)]).transform((v) => v || null),
  phone: optionalText(50),
  dueDay,
};
const money = z.string().transform((v, ctx) => {
  try {
    const result = parseMoney(v);
    if (result.lte(0)) throw new Error();
    return result;
  } catch {
    ctx.addIssue({ code: "custom", message: "Enter an amount greater than zero with at most two decimal places." });
    return z.NEVER;
  }
});
const date = z.string().transform((v, ctx) => {
  try { return parseDate(v); }
  catch { ctx.addIssue({ code: "custom", message: "Enter a valid date." }); return z.NEVER; }
});

async function submit(path: string, operation: () => Promise<void | string>) {
  let error = "";
  let success = "Saved successfully";
  try {
    success = (await operation()) || success;
  } catch (e) {
    if (e instanceof FormError) error = e.message;
    else if (e instanceof z.ZodError) error = e.issues[0]?.message ?? "Check the form.";
    else if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") error = "This record already exists.";
    else if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034") error = "A concurrent change conflicted with this operation. Please retry.";
    else {
      console.error(`Operation failed: ${path}`, e);
      error = "The operation failed. Check the server logs and database connection.";
    }
  }
  revalidatePath("/", "layout");
  redirect(`${path}${path.includes("?") ? "&" : "?"}${error ? `error=${encodeURIComponent(error)}` : `success=${encodeURIComponent(success)}`}`);
}

function editPath(path: string, form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? `${path}?edit=${encodeURIComponent(value)}` : path;
}

export async function addProperty(form: FormData) {
  const user = await requireUser();
  await submit("/properties", async () => {
    const data = z.object({ name: text(150), address: text(500), type: text(50), unit: text(100) }).parse(Object.fromEntries(form));
    await db.property.create({ data: { ownerId: user.id, name: data.name, address: data.address, type: data.type, units: { create: { name: data.unit } } } });
  });
}

export async function addUnit(form: FormData) {
  const user = await requireUser();
  await submit("/properties", async () => {
    const data = z.object({ propertyId: id, name: text(100) }).parse(Object.fromEntries(form));
    const property = await db.property.findFirst({ where: { id: data.propertyId, ownerId: user.id } });
    if (!property) throw new FormError("Property not found.");
    await db.unit.create({ data: { propertyId: property.id, name: data.name } });
  });
}

export async function editProperty(form: FormData) {
  const user = await requireUser();
  await submit(editPath("/properties", form, "propertyId"), async () => {
    const data = z.object({ propertyId: id, name: text(150), address: text(500), type: text(50) }).parse(Object.fromEntries(form));
    const result = await db.property.updateMany({
      where: { id: data.propertyId, ownerId: user.id },
      data: { name: data.name, address: data.address, type: data.type },
    });
    if (!result.count) throw new FormError("Property not found.");
  });
}

export async function addTenant(form: FormData) {
  const user = await requireUser();
  await submit("/tenants", async () => {
    const data = z.object(tenantFields).parse(Object.fromEntries(form));
    await db.tenant.create({ data: { ...data, ownerId: user.id } });
  });
}

export async function editTenant(form: FormData) {
  const user = await requireUser();
  await submit(editPath("/tenants", form, "tenantId"), async () => {
    const data = z.object({ tenantId: id, ...tenantFields }).parse(Object.fromEntries(form));
    await db.$transaction(async (tx) => {
      const result = await tx.tenant.updateMany({
        where: { id: data.tenantId, ownerId: user.id },
        data: { name: data.name, email: data.email, phone: data.phone, dueDay: data.dueDay },
      });
      if (!result.count) throw new FormError("Tenant not found.");
      await tx.lease.updateMany({ where: { tenantId: data.tenantId, ownerId: user.id }, data: { dueDay: data.dueDay } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  });
}

export async function setTenantStatus(form: FormData) {
  const user = await requireUser();
  await submit("/tenants", async () => {
    const data = z.object({ tenantId: id, status: z.enum(["active", "inactive"]) }).parse(Object.fromEntries(form));
    const result = await db.tenant.updateMany({
      where: { id: data.tenantId, ownerId: user.id },
      data: { active: data.status === "active" },
    });
    if (!result.count) throw new FormError("Tenant not found.");
  });
}

export async function deleteTenant(form: FormData) {
  const user = await requireUser();
  await submit("/tenants", async () => {
    const data = z.object({ tenantId: id }).parse(Object.fromEntries(form));
    try {
      const result = await db.tenant.deleteMany({
        where: { id: data.tenantId, ownerId: user.id, leases: { none: {} } },
      });
      if (!result.count) {
        const tenant = await db.tenant.findFirst({ where: { id: data.tenantId, ownerId: user.id }, select: { id: true } });
        if (!tenant) throw new FormError("Tenant not found.");
        throw new FormError("Tenants with lease history cannot be deleted. Deactivate the tenant instead.");
      }
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
        throw new FormError("Tenants with lease history cannot be deleted. Deactivate the tenant instead.");
      }
      throw e;
    }
  });
}

export async function addLease(form: FormData) {
  const user = await requireUser();
  await submit("/leases", async () => {
    const data = z.object({ tenantId: id, unitId: id, startDate: date, endDate: date, monthlyRent: money }).parse(Object.fromEntries(form));
    if (data.endDate < data.startDate) throw new FormError("The lease end date must be on or after the start date.");
    await db.$transaction(async (tx) => {
      const tenant = await tx.tenant.findFirst({ where: { id: data.tenantId, ownerId: user.id, active: true } });
      const unit = await tx.unit.findFirst({ where: { id: data.unitId, property: { ownerId: user.id } } });
      if (!tenant || !unit) throw new FormError("Active tenant or unit not found.");
      if (tenant.dueDay === null) throw new FormError("Set the tenant's due day before creating a lease.");
      const overlap = await tx.lease.findFirst({ where: { tenantId: tenant.id, unitId: unit.id, startDate: { lte: data.endDate }, endDate: { gte: data.startDate } } });
      if (overlap) throw new FormError("This tenant already has a lease for this unit overlapping those dates.");
      await tx.lease.create({ data: { ...data, dueDay: tenant.dueDay, ownerId: user.id, createdAt: new Date() } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  });
}

export async function editLease(form: FormData) {
  const user = await requireUser();
  await submit(editPath("/leases", form, "leaseId"), async () => {
    const data = z.object({ leaseId: id, tenantId: id, unitId: id, startDate: date, endDate: date, monthlyRent: money }).parse(Object.fromEntries(form));
    if (data.endDate < data.startDate) throw new FormError("The lease end date must be on or after the start date.");
    await db.$transaction(async (tx) => {
      const lease = await tx.lease.findFirst({
        where: { id: data.leaseId, ownerId: user.id },
        include: { invoices: { select: { period: true } } },
      });
      if (!lease) throw new FormError("Lease not found.");
      if (lease.invoices.length && (lease.tenantId !== data.tenantId || lease.unitId !== data.unitId)) {
        throw new FormError("The tenant or unit cannot be changed after invoices have been issued.");
      }
      const tenant = await tx.tenant.findFirst({ where: { id: data.tenantId, ownerId: user.id } });
      const unit = await tx.unit.findFirst({ where: { id: data.unitId, property: { ownerId: user.id } } });
      if (!tenant || !unit || (!tenant.active && tenant.id !== lease.tenantId)) throw new FormError("Tenant or unit not found.");
      if (tenant.dueDay === null) throw new FormError("Set the tenant's due day before editing this lease.");
      for (const invoice of lease.invoices) {
        const first = parseDate(`${invoice.period}-01`);
        const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
        if (data.startDate > last || data.endDate < first) throw new FormError("The lease must continue to overlap all invoiced months.");
      }
      const overlap = await tx.lease.findFirst({ where: {
        id: { not: lease.id }, tenantId: tenant.id, unitId: unit.id,
        startDate: { lte: data.endDate }, endDate: { gte: data.startDate },
      } });
      if (overlap) throw new FormError("This tenant already has a lease for this unit overlapping those dates.");
      await tx.lease.update({ where: { id: lease.id }, data: {
        tenantId: tenant.id, unitId: unit.id, startDate: data.startDate,
        endDate: data.endDate, monthlyRent: data.monthlyRent, dueDay: tenant.dueDay,
      } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  });
}

export async function generateAllDueInvoices() {
  const user = await requireUser();
  await submit("/invoices", async () => {
    try {
      const count = await generateCurrentMonthDueInvoices(user.id, new Date());
      return `Generated ${count} invoice${count === 1 ? "" : "s"}. Existing invoices were skipped.`;
    } catch (error) {
      console.error("Bulk invoice generation failed", error);
      throw new FormError("Invoice generation failed. Some invoices may have been created; you can safely retry.");
    }
  });
}

export async function addInvoice(form: FormData) {
  const user = await requireUser();
  await submit("/invoices", async () => {
    const data = z.object({ leaseId: id, period: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/, "Enter a valid billing month.") }).parse(Object.fromEntries(form));
    await db.$transaction(async (tx) => {
      const lease = await tx.lease.findFirst({ where: { id: data.leaseId, ownerId: user.id } });
      if (!lease) throw new FormError("Lease not found.");
      const dueDate = dueDateForPeriod(data.period, lease.dueDay);
      const first = new Date(Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), 1));
      const last = new Date(Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth() + 1, 0));
      if (lease.startDate > last || lease.endDate < first) throw new FormError("The billing month must overlap the lease.");
      await tx.invoice.create({ data: { ownerId: user.id, leaseId: lease.id, period: data.period, dueDate, amount: lease.monthlyRent } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  });
}

export async function addPayment(form: FormData) {
  const user = await requireUser();
  const path = editPath("/payments", form, "tenantId");
  const period = form.get("period");
  await submit(typeof period === "string" ? `${path}${path.includes("?") ? "&" : "?"}month=${encodeURIComponent(period)}` : path, async () => {
    const data = z.object({
      tenantId: id, period: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/, "Select a valid billing month."),
      amount: money, paidAt: date, method: text(50),
    }).parse(Object.fromEntries(form));
    let entries = 0;
    await db.$transaction(async (tx) => {
      const tenant = await tx.tenant.findFirst({ where: { id: data.tenantId, ownerId: user.id }, select: { id: true } });
      if (!tenant) throw new FormError("Tenant not found.");
      const invoices = await tx.invoice.findMany({
        where: { ownerId: user.id, lease: { tenantId: tenant.id }, period: data.period },
        include: { payments: true }, orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      });
      const open = invoices.map((invoice) => ({ id: invoice.id, balance: outstanding(invoice.amount, invoice.payments) })).filter((invoice) => invoice.balance.gt(0));
      if (!open.length) throw new FormError("No outstanding invoices for this tenant and billing month.");
      const total = open.reduce((sum, invoice) => sum.plus(invoice.balance), new Prisma.Decimal(0));
      if (data.amount.gt(total)) throw new FormError("Payment exceeds the outstanding balance for the selected billing month.");
      let remaining = data.amount;
      for (const invoice of open) {
        const amount = Prisma.Decimal.min(invoice.balance, remaining);
        await tx.payment.create({ data: { invoiceId: invoice.id, amount, paidAt: data.paidAt, method: data.method } });
        entries++;
        remaining = remaining.minus(amount);
        if (remaining.eq(0)) break;
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return `Payment recorded for ${displayMonth(data.period)} across ${entries} invoice${entries === 1 ? "" : "s"}.`;
  });
}

export async function saveElectricity(form: FormData) {
  const user = await requireUser();
  await submit(editPath("/electricity", form, "invoiceId"), async () => {
    if (user.currency !== "INR") throw new FormError("Electricity billing at ₹8 per unit is available only for INR accounts.");
    const data = { invoiceId: id.parse(form.get("invoiceId")), ...electricityReadingsSchema.parse(Object.fromEntries(form)) };
    await db.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id: data.invoiceId, ownerId: user.id }, include: { payments: true, lease: { select: { tenantId: true } } },
      });
      if (!invoice) throw new FormError("Invoice not found.");
      let previousReading = invoice.electricityPreviousReading;
      if (previousReading === null) {
        const previousInvoice = await tx.invoice.findFirst({
          where: {
            ownerId: user.id, lease: { tenantId: invoice.lease.tenantId },
            period: { lt: invoice.period }, electricityCurrentReading: { not: null },
          },
          orderBy: [{ period: "desc" }, { dueDate: "desc" }, { createdAt: "desc" }],
          select: { electricityCurrentReading: true },
        });
        previousReading = previousInvoice?.electricityCurrentReading ?? null;
      }
      if (previousReading !== null && data.previousReading !== previousReading) {
        throw new FormError("Previous reading no longer matches the locked reading. Reload this invoice and try again.");
      }
      const amount = invoiceWithElectricity(invoice.amount, invoice.electricityUnits, data.units);
      if (outstanding(amount, invoice.payments).lt(0)) {
        throw new FormError("The revised bill cannot be less than payments already received.");
      }
      await tx.invoice.update({
        where: { id: invoice.id }, data: {
          amount, electricityUnits: data.units,
          electricityPreviousReading: data.previousReading, electricityCurrentReading: data.currentReading,
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return "Electricity bill saved. Previous reading is locked and outstanding balances updated.";
  });
}

export async function addExpense(form: FormData) {
  const user = await requireUser();
  await submit("/expenses", async () => {
    const data = z.object({ propertyId: id, category: z.enum(["Electricity", "Water", "Maintenance", "Repairs", "Property tax", "Insurance", "Cleaning", "Other"]), amount: money, date, note: optionalText(500) }).parse(Object.fromEntries(form));
    const property = await db.property.findFirst({ where: { id: data.propertyId, ownerId: user.id } });
    if (!property) throw new FormError("Property not found.");
    await db.expense.create({ data: { ...data, ownerId: user.id } });
  });
}
