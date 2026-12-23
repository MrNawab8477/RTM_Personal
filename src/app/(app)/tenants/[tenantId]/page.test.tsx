import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { parseMoney } from "@/lib/money";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(), findFirst: vi.fn(), notFound: vi.fn(() => { throw new Error("not-found"); }),
}));
vi.mock("@/lib/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/db", () => ({ db: { tenant: { findFirst: mocks.findFirst } } }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
import TenantPage from "./page";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireUser.mockResolvedValue({ id: "owner-1", currency: "INR" });
});

it("returns not found for tenants outside the signed-in landlord's account", async () => {
  mocks.findFirst.mockResolvedValue(null);
  await expect(TenantPage({ params: Promise.resolve({ tenantId: "other-tenant" }) })).rejects.toThrow("not-found");
  expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "other-tenant", ownerId: "owner-1" } }));
});

it("displays the last saved current reading even when a newer invoice has no readings", async () => {
  const invoice = {
    id: "invoice-1", period: "2026-11", dueDate: new Date("2026-11-01"), createdAt: new Date("2026-11-01"),
    amount: parseMoney("1700"), electricityUnits: 25, electricityPreviousReading: 100, electricityCurrentReading: 125, payments: [],
  };
  mocks.findFirst.mockResolvedValue({
    id: "tenant-1", name: "Meter tenant", email: null, phone: null, dueDay: 1, active: true, createdAt: new Date("2026-11-01"),
    leases: [{
      id: "lease-1", startDate: new Date("2026-11-01"), endDate: new Date("2027-01-31"), monthlyRent: parseMoney("1500"), dueDay: 1,
      unit: { name: "Room 1", property: { name: "Test PG", address: "Address" } },
      invoices: [invoice, { ...invoice, id: "invoice-2", period: "2026-12", electricityUnits: 0, electricityPreviousReading: null, electricityCurrentReading: null, amount: parseMoney("1500") }],
    }],
  });
  const html = renderToStaticMarkup(await TenantPage({ params: Promise.resolve({ tenantId: "tenant-1" }) }));
  expect(html).toContain("<dt>Last electricity meter reading</dt><dd>125</dd>");
  expect(html).toContain("<dt>Last reading billing month</dt><dd>Nov 2026</dd>");
  expect(html).toContain("CURRENT READING");
});

it("shows an explicit not-recorded state when the tenant has no meter readings", async () => {
  mocks.findFirst.mockResolvedValue({
    id: "tenant-1", name: "Meter tenant", email: null, phone: null, dueDay: 1, active: true, createdAt: new Date("2026-11-01"), leases: [],
  });
  const html = renderToStaticMarkup(await TenantPage({ params: Promise.resolve({ tenantId: "tenant-1" }) }));
  expect(html).toContain("<dt>Last electricity meter reading</dt><dd>Not recorded</dd>");
});
