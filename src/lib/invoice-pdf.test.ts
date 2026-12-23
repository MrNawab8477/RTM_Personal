import { expect, it } from "vitest";
import { invoicePdfDefinition, renderInvoicePdf, type InvoicePdfData } from "./invoice-pdf";
import { parseMoney } from "./money";

const createdAt = new Date("2026-12-01");
const invoice: InvoicePdfData = {
  id: "invoice-1", ownerId: "owner-1", leaseId: "lease-1", period: "2026-12", dueDate: createdAt, createdAt,
  amount: parseMoney("1700"), electricityUnits: 25, electricityPreviousReading: 100, electricityCurrentReading: 125,
  payments: [{ id: "payment-1", invoiceId: "invoice-1", amount: parseMoney("1000.10"), paidAt: createdAt, method: "Cash", createdAt }],
  lease: {
    id: "lease-1", ownerId: "owner-1", tenantId: "tenant-1", unitId: "unit-1", startDate: createdAt, endDate: new Date("2027-12-01"), monthlyRent: parseMoney("1500"), dueDay: 1, createdAt,
    tenant: { id: "tenant-1", ownerId: "owner-1", name: "Invoice tenant", email: null, phone: "12345678", active: true, dueDay: 1, createdAt },
    unit: { id: "unit-1", propertyId: "property-1", name: "Room 1", property: {
      id: "property-1", ownerId: "owner-1", name: "Invoice PG", address: "123 Test Road", type: "PG", createdAt,
    } },
  },
};
const landlord = { name: "Invoice landlord", email: "landlord@example.invalid", currency: "INR" };

it("produces a PDF with the rent, readings, electricity and exact partial-payment balance", async () => {
  const definition = JSON.stringify(invoicePdfDefinition(invoice, landlord));
  for (const text of ["Invoice tenant", "Invoice PG / Room 1", "01 Dec 2026", "₹1,500.00", "₹200.00", "₹1,700.00", "₹1,000.10", "₹699.90", "Previous meter reading: 100", "Current meter reading: 125"]) {
    expect(definition).toContain(text);
  }
  const pdf = await renderInvoicePdf(invoice, landlord);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.subarray(-10).toString()).toContain("%%EOF");
});

it("uses updated readings and payments instead of an earlier PDF snapshot", async () => {
  const revised = { ...invoice, amount: parseMoney("1900"), electricityUnits: 50, electricityCurrentReading: 150 };
  const definition = JSON.stringify(invoicePdfDefinition(revised, landlord));
  expect(definition).toContain("₹1,500.00");
  expect(definition).toContain("₹400.00");
  expect(definition).toContain("₹899.90");
  expect(definition).toContain("Current meter reading: 150");
  const pdf = await renderInvoicePdf(revised, landlord);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
});
