import { Workbook } from "exceljs";
import { expect, it } from "vitest";
import { createWorkbook, invoiceExportSheets, tableExportSheet } from "./table-export";
import { groupTenantInvoices, type TenantInvoiceRecord } from "./tenant-invoices";

it("exports selected table values without actions and keeps spreadsheet-like text literal", async () => {
  const sheet = tableExportSheet(
    ["NAME", "ACTIONS", "PHONE"],
    [["=1+1", "Edit", "00123"], ["Alex", "Delete", "+123"]],
  );
  const workbook = new Workbook();
  await workbook.xlsx.load((await createWorkbook([sheet])).buffer);
  const table = workbook.getWorksheet("Table")!;
  expect(table.getRow(1).values).toEqual([, "NAME", "PHONE"]);
  expect(table.getRow(2).values).toEqual([, "=1+1", "00123"]);
  expect(table.getRow(3).values).toEqual([, "Alex", "+123"]);
});

it("exports filtered tenant summaries and every matching invoice, including meter details", async () => {
  const invoice: TenantInvoiceRecord = {
    id: "1", tenantId: "a", tenantName: "Alex", propertyUnit: "Home / 1", period: "2026-12",
    dueDate: "2026-12-01", amount: "180.00", balance: "80.00", status: "Unpaid",
    electricityUnits: 10, electricityPreviousReading: 100, electricityCurrentReading: 110,
  };
  const groups = groupTenantInvoices([
    invoice,
    { ...invoice, id: "2", period: "2026-11", dueDate: "2026-11-01" },
    { ...invoice, id: "3", tenantId: "b", tenantName: "Blake" },
  ], { search: "Alex", facets: {}, from: "2026-12-01", to: "" });
  const workbook = new Workbook();
  await workbook.xlsx.load((await createWorkbook(invoiceExportSheets(groups, "INR", "electricity"))).buffer);
  expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Tenant summaries", "Invoice details"]);
  expect(workbook.worksheets[0].rowCount).toBe(2);
  expect(workbook.worksheets[0].getRow(2).values).toEqual([, "Alex", "Home / 1", "1 (1 unpaid)", "10", "₹80.00", "₹180.00", "₹100.00", "₹80.00"]);
  expect(workbook.worksheets[1].rowCount).toBe(2);
  expect(workbook.worksheets[1].getRow(2).values).toEqual([, "Alex", "Home / 1", "Dec 2026", "01 Dec 2026", "₹100.00", "100", "110", "10", "₹80.00", "₹180.00", "₹100.00", "₹80.00", "Unpaid"]);
});
