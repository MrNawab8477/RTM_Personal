import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TenantInvoiceTable } from "./tenant-invoice-table";
import type { TenantInvoiceRecord } from "@/lib/tenant-invoices";

const invoices: TenantInvoiceRecord[] = [
  { id: "first", tenantId: "a", tenantName: "Alex", propertyUnit: "PG / Room", period: "2026-11", dueDate: "2026-11-01", amount: "1620.00", balance: "1599.70", status: "Overdue", electricityUnits: 15, electricityPreviousReading: 100, electricityCurrentReading: 115 },
  { id: "second", tenantId: "a", tenantName: "Alex", propertyUnit: "PG / Room", period: "2026-12", dueDate: "2026-12-01", amount: "1580.00", balance: "1580.00", status: "Unpaid", electricityUnits: 10, electricityPreviousReading: 115, electricityCurrentReading: 125 },
  { id: "third", tenantId: "b", tenantName: "Alex", propertyUnit: "PG / Room", period: "2026-12", dueDate: "2026-12-01", amount: "10.00", balance: "0.00", status: "Paid", electricityUnits: 0, electricityPreviousReading: null, electricityCurrentReading: null },
];

it("groups electricity bills by tenant with summed consumption and collapsible monthly readings", () => {
  const html = renderToStaticMarkup(<TenantInvoiceTable variant="electricity" invoices={invoices} currency="INR" empty="No bills" />);
  const rows = [...html.matchAll(/<tr class="tenant-summary-row">([\s\S]*?)<\/tr>/g)];
  expect(rows).toHaveLength(2);
  expect(rows[0][1]).toContain("<td>25</td><td>₹200.00</td><td>₹3,200.00</td><td>₹20.30</td>");
  expect(rows[0][1]).toContain("₹3,179.70");
  expect(html.match(/aria-expanded="false"/g)).toHaveLength(2);
  expect(html.match(/hidden="" class="tenant-invoice-details"/g)).toHaveLength(2);
  expect(html).toContain('colSpan="9"');
  expect(html).toContain("<td>100</td><td>115</td><td>15</td><td>₹120.00</td>");
  expect(html).toContain('href="/electricity?edit=second">Update reading</a>');
  expect(html).toContain('href="/electricity?edit=third">Add readings</a>');
  expect(html).toContain('href="/api/invoices/second/pdf">Download PDF</a>');
  expect(html).toContain("<th>PREVIOUS READING</th><th>CURRENT READING</th>");
});

it("preserves the existing rent summary layout", () => {
  const html = renderToStaticMarkup(<TenantInvoiceTable invoices={invoices} currency="INR" empty="No invoices" />);
  const rows = [...html.matchAll(/<tr class="tenant-summary-row">([\s\S]*?)<\/tr>/g)];
  expect(rows).toHaveLength(2);
  expect(rows[0][1]).toContain("<td>₹3,200.00</td><td>₹20.30</td>");
  expect(rows[0][1]).not.toContain("₹200.00");
  expect(html).toContain('colSpan="7"');
  expect(html.match(/>Download PDF<\/a>/g)).toHaveLength(3);
});

it.each([true, false])("keeps compact invoice columns aligned with local filter controls set to %s", (controls) => {
  const html = renderToStaticMarkup(<TenantInvoiceTable variant="compact" controls={controls} invoices={invoices} currency="INR" empty="No invoices" />);
  const details = [...html.matchAll(/<table aria-label="Invoice details[^"]*">([\s\S]*?)<\/table>/g)];
  expect(details).toHaveLength(2);
  const headers = [...details[0][1].matchAll(/<th>(.*?)<\/th>/g)].map((match) => match[1]);
  expect(headers).toEqual(["MONTH", "DUE DATE", "RENT", "UNITS USED", "ELECTRICITY", "TOTAL AMOUNT", "PAID", "BALANCE", "STATUS", "ACTIONS"]);
  for (const [, table] of details) {
    const body = table.split("<tbody>")[1];
    for (const [, row] of body.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
      expect(row.match(/<td>/g)).toHaveLength(headers.length);
    }
    expect(table).not.toContain("PG / Room");
  }
  expect(details[0][1]).toContain("<td>Nov 2026</td><td>01 Nov 2026</td><td>₹1,500.00</td><td>15</td><td>₹120.00</td>");
  expect(html).toContain('href="/api/invoices/second/pdf">Download PDF</a>');
});
