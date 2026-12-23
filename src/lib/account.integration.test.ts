import { randomUUID, createHash } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "./db";
import { deleteOwnedAccount } from "./account";
import { refreshAuthToken } from "./auth";

const owners: string[] = [];
const limitKeys: string[] = [];
const date = new Date("2099-01-01T00:00:00Z");

async function createWorkspace() {
  const user = await db.user.create({ data: {
    name: "Delete account fixture", email: `delete-${randomUUID()}@example.invalid`, passwordHash: "fixture-local-hash",
    googleAccount: { create: { id: `delete-google-${randomUUID()}` } },
  } });
  owners.push(user.id);
  const property = await db.property.create({ data: { ownerId: user.id, name: "Fixture property", address: "Fixture address", type: "PG", units: { create: { name: "Fixture unit" } } }, include: { units: true } });
  const tenant = await db.tenant.create({ data: { ownerId: user.id, name: "Fixture tenant" } });
  const lease = await db.lease.create({ data: { ownerId: user.id, tenantId: tenant.id, unitId: property.units[0].id, startDate: date, endDate: new Date("2099-12-31T00:00:00Z"), monthlyRent: 100, dueDay: 1 } });
  const invoice = await db.invoice.create({ data: { ownerId: user.id, leaseId: lease.id, period: "2099-01", dueDate: date, amount: 100 } });
  const payment = await db.payment.create({ data: { invoiceId: invoice.id, amount: 10, paidAt: date, method: "Cash" } });
  await db.expense.create({ data: { ownerId: user.id, propertyId: property.id, category: "Fixture", amount: 20, date } });
  const key = createHash("sha256").update(`delete-account:${user.id}`).digest("hex");
  limitKeys.push(key);
  await db.recoveryLimit.create({ data: { key, attempts: 1, expiresAt: new Date(Date.now() + 900000) } });
  return { user, property, tenant, lease, invoice, payment, key };
}

function snapshot(id: string) {
  return db.user.findUniqueOrThrow({ where: { id }, include: {
    properties: { include: { units: true } }, tenants: true, leases: { orderBy: { id: "asc" } },
    invoices: { include: { payments: true } }, expenses: true, googleAccount: true,
  } });
}

describe.skipIf(process.env.RENTEASE_ACCOUNT_INTEGRATION !== "1")("Account deletion SQL Server persistence", () => {
  afterAll(async () => {
    try {
      if (owners.length) {
        const ownerId = { in: owners };
        await db.payment.deleteMany({ where: { invoice: { ownerId } } });
        await db.invoice.deleteMany({ where: { ownerId } });
        await db.lease.deleteMany({ where: { ownerId } });
        await db.tenant.deleteMany({ where: { ownerId } });
        await db.expense.deleteMany({ where: { ownerId } });
        await db.unit.deleteMany({ where: { property: { ownerId } } });
        await db.property.deleteMany({ where: { ownerId } });
        await db.googleAccount.deleteMany({ where: { userId: ownerId } });
        await db.recoveryLimit.deleteMany({ where: { key: { in: limitKeys } } });
        await db.user.deleteMany({ where: { id: ownerId } });
      }
    } finally { await db.$disconnect(); }
  });

  it("removes the entire target workspace while preserving another landlord and invalidating old sessions", async () => {
    const target = await createWorkspace();
    const other = await createWorkspace();
    const unchanged = await snapshot(other.user.id);
    expect(await deleteOwnedAccount(target.user)).toBe(true);
    expect(await db.user.findUnique({ where: { id: target.user.id } })).toBeNull();
    const where = { ownerId: target.user.id };
    expect(await Promise.all([
      db.invoice.count({ where }), db.lease.count({ where }), db.tenant.count({ where }),
      db.expense.count({ where }), db.property.count({ where }),
    ])).toEqual([0, 0, 0, 0, 0]);
    expect(await db.payment.findUnique({ where: { id: target.payment.id } })).toBeNull();
    expect(await db.unit.findUnique({ where: { id: target.property.units[0].id } })).toBeNull();
    expect(await db.googleAccount.count({ where: { userId: target.user.id } })).toBe(0);
    expect(await db.recoveryLimit.findUnique({ where: { key: target.key } })).toBeNull();
    expect(await snapshot(other.user.id)).toEqual(unchanged);
    expect(await db.recoveryLimit.findUnique({ where: { key: other.key } })).not.toBeNull();
    expect((await refreshAuthToken({ sub: target.user.id, authVersion: target.user.authVersion })).sub).toBeUndefined();
  });

  it("rolls back all deletions rather than touching another landlord's inconsistent references", async () => {
    const target = await createWorkspace();
    const foreign = await createWorkspace();
    await db.lease.create({ data: { ownerId: foreign.user.id, tenantId: target.tenant.id, unitId: target.property.units[0].id, startDate: date, endDate: new Date("2099-12-31T00:00:00Z"), monthlyRent: 50, dueDay: 1 } });
    const original = await snapshot(target.user.id);
    const other = await snapshot(foreign.user.id);
    await expect(deleteOwnedAccount(target.user)).rejects.toThrow();
    expect(await snapshot(target.user.id)).toEqual(original);
    expect(await snapshot(foreign.user.id)).toEqual(other);
    expect(await db.recoveryLimit.findUnique({ where: { key: target.key } })).not.toBeNull();
  });
});
