import { Prisma } from "@prisma/client";
import { displayDate, displayMonth, parseDate } from "./dates";
import { electricityCharge, electricityRate } from "./electricity";
import { formatMoney } from "./money";
import type { groupTenantInvoices } from "./tenant-invoices";

export type ExportSheet = { name: string; columns: string[]; rows: string[][] };

export function tableExportSheet(columns: string[], rows: string[][]): ExportSheet {
  const indexes = columns.flatMap((column, index) => column === "ACTIONS" ? [] : [index]);
  return {
    name: "Table",
    columns: indexes.map((index) => columns[index]),
    rows: rows.map((row) => indexes.map((index) => row[index] ?? "")),
  };
}

export function invoiceExportSheets(
  groups: ReturnType<typeof groupTenantInvoices>,
  currency: string,
  variant: "rent" | "electricity" | "compact",
): ExportSheet[] {
  const format = (amount: Prisma.Decimal) => formatMoney(amount, currency);
  const electricity = variant === "electricity";
  return [
    {
      name: "Tenant summaries",
      columns: ["TENANT", "PROPERTY / UNIT", "INVOICES", ...(electricity ? ["UNITS USED", "ELECTRICITY"] : []), electricity ? "TOTAL BILL" : "TOTAL AMOUNT", "PAID", "OUTSTANDING"],
      rows: groups.map((group) => {
        const units = group.invoices.reduce((total, invoice) => total.plus(invoice.electricityUnits), new Prisma.Decimal(0));
        return [
          group.tenantName, [...new Set(group.invoices.map((invoice) => invoice.propertyUnit))].join(", "),
          `${group.invoices.length} (${group.invoices.filter((invoice) => new Prisma.Decimal(invoice.balance).gt(0)).length} unpaid)`,
          ...(electricity ? [units.toString(), format(units.times(electricityRate))] : []),
          format(group.amount), format(group.paid), format(group.balance),
        ];
      }),
    },
    {
      name: "Invoice details",
      columns: ["TENANT", "PROPERTY / UNIT", "MONTH", "DUE DATE", "RENT", "PREVIOUS READING", "CURRENT READING", "UNITS USED", "ELECTRICITY", "TOTAL AMOUNT", "PAID", "BALANCE", "STATUS"],
      rows: groups.flatMap((group) => group.invoices.map((invoice) => {
        const amount = new Prisma.Decimal(invoice.amount);
        const balance = new Prisma.Decimal(invoice.balance);
        const charge = electricityCharge(invoice.electricityUnits);
        return [
          group.tenantName, invoice.propertyUnit, displayMonth(invoice.period), displayDate(parseDate(invoice.dueDate)),
          format(amount.minus(charge)), String(invoice.electricityPreviousReading ?? "Not recorded"),
          String(invoice.electricityCurrentReading ?? "Not recorded"), String(invoice.electricityUnits),
          format(charge), format(amount), format(amount.minus(balance)), format(balance), invoice.status,
        ];
      })),
    },
  ];
}

export async function createWorkbook(sheets: ExportSheet[]): Promise<Uint8Array<ArrayBuffer>> {
  const { Workbook } = await import("exceljs");
  const workbook = new Workbook();
  for (const sheet of sheets) {
    const worksheet = workbook.addWorksheet(sheet.name);
    worksheet.addRow(sheet.columns);
    worksheet.addRows(sheet.rows);
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
