import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PaymentForm } from "./payment-form";
import type { TenantInvoiceRecord } from "@/lib/tenant-invoices";

const invoices: TenantInvoiceRecord[] = [
  { id: "a1", tenantId: "a", tenantName: "Alex", propertyUnit: "PG / Room", period: "2026-11", dueDate: "2026-11-01", amount: "100.10", balance: "100.10", status: "Overdue", electricityUnits: 0, electricityPreviousReading: null, electricityCurrentReading: null },
  { id: "a2", tenantId: "a", tenantName: "Alex", propertyUnit: "PG / Room", period: "2026-12", dueDate: "2026-12-01", amount: "50.20", balance: "50.20", status: "Unpaid", electricityUnits: 0, electricityPreviousReading: null, electricityCurrentReading: null },
];
const tenants = [{ id: "a", name: "Alex" }, { id: "b", name: "Blair" }];
const action = async () => {};

it("shows a tenant's total and every monthly due, with a separate payment-month field", () => {
  const html = renderToStaticMarkup(<PaymentForm tenants={tenants} invoices={invoices} currency="INR" today="2026-12-23"
    initialTenantId="a" initialPeriod="2026-11" action={action} />);
  expect(html).toContain('name="tenantId"');
  expect(html).toContain('name="period"');
  expect(html).not.toContain('name="invoiceId"');
  expect(html).toContain("<dt>Total tenant outstanding</dt><dd>₹150.30</dd>");
  expect(html).toContain("<dt>Selected month due</dt><dd>₹100.10</dd>");
  expect(html).toContain("<td>Nov 2026</td>");
  expect(html).toContain("<td>Dec 2026</td>");
  expect(html).toContain('max="100.10"');
});

it("disables payment when a selected tenant has no dues", () => {
  const html = renderToStaticMarkup(<PaymentForm tenants={tenants} invoices={invoices} currency="INR" today="2026-12-23"
    initialTenantId="b" action={action} />);
  expect(html).toContain("This tenant has no outstanding invoices.");
  expect(html).toContain("<dt>Total tenant outstanding</dt><dd>₹0.00</dd>");
  expect(html).toContain('disabled="">Record payment</button>');
});
