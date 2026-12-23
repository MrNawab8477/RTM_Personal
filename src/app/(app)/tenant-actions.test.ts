import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: {
    property: { updateMany: vi.fn() },
    tenant: { updateMany: vi.fn(), deleteMany: vi.fn(), findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
  requireUser: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
}));

vi.mock("@/lib/db", () => ({ db: mocks.db }));
vi.mock("@/lib/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

import { addLease, deleteTenant, editLease, editProperty, editTenant, setTenantStatus } from "./actions";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

describe("tenant management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue({ id: "owner-1" });
  });

  it("scopes status changes to the signed-in landlord", async () => {
    mocks.db.tenant.updateMany.mockResolvedValue({ count: 1 });
    await expect(setTenantStatus(form({ tenantId: "tenant-1", status: "inactive" }))).rejects.toThrow("redirect:/tenants?success=");
    expect(mocks.db.tenant.updateMany).toHaveBeenCalledWith({
      where: { id: "tenant-1", ownerId: "owner-1" },
      data: { active: false },
    });
  });

  it("does not allow a landlord to edit another landlord's property", async () => {
    mocks.db.property.updateMany.mockResolvedValue({ count: 0 });
    await expect(editProperty(form({ propertyId: "other", name: "Property", address: "Address", type: "PG" }))).rejects.toThrow("Property%20not%20found");
    expect(mocks.db.property.updateMany).toHaveBeenCalledWith({
      where: { id: "other", ownerId: "owner-1" },
      data: { name: "Property", address: "Address", type: "PG" },
    });
  });

  it("prevents deleting tenants with lease history", async () => {
    mocks.db.tenant.deleteMany.mockResolvedValue({ count: 0 });
    mocks.db.tenant.findFirst.mockResolvedValue({ id: "tenant-1" });
    await expect(deleteTenant(form({ tenantId: "tenant-1" }))).rejects.toThrow("lease%20history");
    expect(mocks.db.tenant.deleteMany).toHaveBeenCalledWith({
      where: { id: "tenant-1", ownerId: "owner-1", leases: { none: {} } },
    });
  });

  it("deletes a tenant without lease history", async () => {
    mocks.db.tenant.deleteMany.mockResolvedValue({ count: 1 });
    await expect(deleteTenant(form({ tenantId: "tenant-1" }))).rejects.toThrow("redirect:/tenants?success=");
    expect(mocks.db.tenant.findFirst).not.toHaveBeenCalled();
  });

  it("does not allow a tenant from another account to be deleted", async () => {
    mocks.db.tenant.deleteMany.mockResolvedValue({ count: 0 });
    mocks.db.tenant.findFirst.mockResolvedValue(null);
    await expect(deleteTenant(form({ tenantId: "other-tenant" }))).rejects.toThrow("Tenant%20not%20found");
    expect(mocks.db.tenant.findFirst).toHaveBeenCalledWith({
      where: { id: "other-tenant", ownerId: "owner-1" },
      select: { id: true },
    });
  });

  it("rejects a new lease for an inactive tenant", async () => {
    const tx = {
      tenant: { findFirst: vi.fn().mockResolvedValue(null) },
      unit: { findFirst: vi.fn().mockResolvedValue({ id: "unit-1" }) },
      lease: { findFirst: vi.fn(), create: vi.fn() },
    };
    mocks.db.$transaction.mockImplementation(async (callback) => callback(tx));
    await expect(addLease(form({
      tenantId: "tenant-1", unitId: "unit-1", startDate: "2026-01-01",
      endDate: "2026-12-31", monthlyRent: "100.00", dueDay: "1",
    }))).rejects.toThrow("Active%20tenant%20or%20unit%20not%20found");
    expect(tx.tenant.findFirst).toHaveBeenCalledWith({ where: { id: "tenant-1", ownerId: "owner-1", active: true } });
    expect(tx.lease.create).not.toHaveBeenCalled();
  });

  it("allows another tenant to have an overlapping lease in the same unit", async () => {
    const tx = {
      tenant: { findFirst: vi.fn().mockResolvedValue({ id: "tenant-2", dueDay: 15 }) },
      unit: { findFirst: vi.fn().mockResolvedValue({ id: "unit-1" }) },
      lease: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({}) },
    };
    mocks.db.$transaction.mockImplementation(async (callback) => callback(tx));
    await expect(addLease(form({
      tenantId: "tenant-2", unitId: "unit-1", startDate: "2026-01-01",
      endDate: "2026-12-31", monthlyRent: "100.00", dueDay: "1",
    }))).rejects.toThrow("redirect:/leases?success=");
    expect(tx.lease.findFirst).toHaveBeenCalledWith({ where: {
      tenantId: "tenant-2", unitId: "unit-1",
      startDate: { lte: new Date("2026-12-31T00:00:00Z") },
      endDate: { gte: new Date("2026-01-01T00:00:00Z") },
    } });
    expect(tx.lease.create).toHaveBeenCalledTimes(1);
    expect(tx.lease.create).toHaveBeenCalledWith({ data: expect.objectContaining({ dueDay: 15 }) });
  });

  it("rejects overlapping leases for the same tenant in the same unit", async () => {
    const tx = {
      tenant: { findFirst: vi.fn().mockResolvedValue({ id: "tenant-1", dueDay: 1 }) },
      unit: { findFirst: vi.fn().mockResolvedValue({ id: "unit-1" }) },
      lease: { findFirst: vi.fn().mockResolvedValue({ id: "existing" }), create: vi.fn() },
    };
    mocks.db.$transaction.mockImplementation(async (callback) => callback(tx));
    await expect(addLease(form({
      tenantId: "tenant-1", unitId: "unit-1", startDate: "2026-01-01",
      endDate: "2026-12-31", monthlyRent: "100.00", dueDay: "1",
    }))).rejects.toThrow("This%20tenant%20already%20has%20a%20lease");
    expect(tx.lease.create).not.toHaveBeenCalled();
  });

  it("updates a tenant's due day on all their leases without changing invoices", async () => {
    const tx = {
      tenant: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      lease: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
    };
    mocks.db.$transaction.mockImplementation(async (callback) => callback(tx));
    await expect(editTenant(form({ tenantId: "tenant-1", name: "Tenant", email: "", phone: "", dueDay: "12" }))).rejects.toThrow("redirect:/tenants?edit=tenant-1&success=");
    expect(tx.tenant.updateMany).toHaveBeenCalledWith({
      where: { id: "tenant-1", ownerId: "owner-1" },
      data: { name: "Tenant", email: null, phone: null, dueDay: 12 },
    });
    expect(tx.lease.updateMany).toHaveBeenCalledWith({ where: { tenantId: "tenant-1", ownerId: "owner-1" }, data: { dueDay: 12 } });
  });

  it("rejects reassignment of an invoiced lease", async () => {
    const tx = {
      lease: { findFirst: vi.fn().mockResolvedValue({ id: "lease-1", tenantId: "tenant-1", unitId: "unit-1", invoices: [{ period: "2026-03" }] }), update: vi.fn() },
    };
    mocks.db.$transaction.mockImplementation(async (callback) => callback(tx));
    await expect(editLease(form({
      leaseId: "lease-1", tenantId: "tenant-2", unitId: "unit-1",
      startDate: "2026-01-01", endDate: "2026-12-31", monthlyRent: "100.00",
    }))).rejects.toThrow("tenant%20or%20unit%20cannot%20be%20changed");
    expect(tx.lease.update).not.toHaveBeenCalled();
  });

  it("changes lease rent without updating issued invoices", async () => {
    const tx = {
      lease: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: "lease-1", tenantId: "tenant-1", unitId: "unit-1", invoices: [{ period: "2026-03" }] }).mockResolvedValueOnce(null),
        update: vi.fn().mockResolvedValue({}),
      },
      tenant: { findFirst: vi.fn().mockResolvedValue({ id: "tenant-1", dueDay: 12, active: true }) },
      unit: { findFirst: vi.fn().mockResolvedValue({ id: "unit-1" }) },
    };
    mocks.db.$transaction.mockImplementation(async (callback) => callback(tx));
    await expect(editLease(form({
      leaseId: "lease-1", tenantId: "tenant-1", unitId: "unit-1",
      startDate: "2026-01-01", endDate: "2026-12-31", monthlyRent: "200.00",
    }))).rejects.toThrow("redirect:/leases?edit=lease-1&success=");
    expect(tx.lease.update).toHaveBeenCalledWith({
      where: { id: "lease-1" },
      data: expect.objectContaining({ monthlyRent: expect.objectContaining({}), dueDay: 12 }),
    });
    expect(tx.lease.update.mock.calls[0][0].data.monthlyRent.toFixed(2)).toBe("200.00");
  });

  it("prevents lease dates from excluding an invoiced month", async () => {
    const tx = {
      lease: { findFirst: vi.fn().mockResolvedValue({ id: "lease-1", tenantId: "tenant-1", unitId: "unit-1", invoices: [{ period: "2026-03" }] }), update: vi.fn() },
      tenant: { findFirst: vi.fn().mockResolvedValue({ id: "tenant-1", dueDay: 12, active: true }) },
      unit: { findFirst: vi.fn().mockResolvedValue({ id: "unit-1" }) },
    };
    mocks.db.$transaction.mockImplementation(async (callback) => callback(tx));
    await expect(editLease(form({
      leaseId: "lease-1", tenantId: "tenant-1", unitId: "unit-1",
      startDate: "2026-04-01", endDate: "2026-12-31", monthlyRent: "200.00",
    }))).rejects.toThrow("lease%20must%20continue%20to%20overlap");
    expect(tx.lease.update).not.toHaveBeenCalled();
  });
});
