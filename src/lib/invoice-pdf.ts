import type { Prisma, User } from "@prisma/client";
import pdfMake from "pdfmake";
import fonts from "pdfmake/build/vfs_fonts";
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { displayDate, displayMonth, indiaDate } from "./dates";
import { electricityCharge, electricityRate } from "./electricity";
import { formatMoney, invoiceStatus, outstanding } from "./money";

function bundledFont(name: string) {
  const data = fonts[name];
  if (typeof data !== "string") throw new Error(`Bundled PDF font is missing or invalid: ${name}`);
  return Buffer.from(data, "base64");
}

pdfMake.setFonts({
  Roboto: {
    normal: bundledFont("Roboto-Regular.ttf"),
    bold: bundledFont("Roboto-Medium.ttf"),
    italics: bundledFont("Roboto-Italic.ttf"),
    bolditalics: bundledFont("Roboto-MediumItalic.ttf"),
  },
});
pdfMake.setUrlAccessPolicy(() => false);
pdfMake.setLocalAccessPolicy(() => false);

export type InvoicePdfData = Prisma.InvoiceGetPayload<{
  include: { payments: true; lease: { include: { tenant: true; unit: { include: { property: true } } } } };
}>;
type InvoiceLandlord = Pick<User, "name" | "email" | "currency">;

export function invoicePdfDefinition(invoice: InvoicePdfData, landlord: InvoiceLandlord): TDocumentDefinitions {
  const { tenant, unit } = invoice.lease;
  const electricity = electricityCharge(invoice.electricityUnits);
  const balance = outstanding(invoice.amount, invoice.payments);
  const today = indiaDate(new Date());
  const format = (amount: Prisma.Decimal) => formatMoney(amount, landlord.currency);
  const rateNote: Content[] = landlord.currency === "INR"
    ? [{ text: `Electricity rate: ₹${electricityRate} per unit`, margin: [0, 0, 0, 8] }] : [];
  return {
    pageSize: "A4", pageMargins: [40, 40, 40, 50],
    defaultStyle: { font: "Roboto", fontSize: 10, color: "#203047" },
    info: { title: `Invoice ${invoice.period} - ${tenant.name}`, author: landlord.name, creator: "RentEase" },
    styles: {
      title: { fontSize: 24, bold: true, color: "#183153", margin: [0, 0, 0, 12] },
      heading: { fontSize: 12, bold: true, color: "#087e8b", margin: [0, 16, 0, 8] },
      label: { bold: true, color: "#183153", margin: [0, 0, 0, 5] },
    },
    footer: (page, pages) => ({ text: `RentEase · ${page} / ${pages}`, alignment: "center", color: "#748197", fontSize: 9, margin: [40, 12, 40, 0] }),
    content: [
      { text: "RENTEASE · RENT INVOICE", style: "title" },
      { text: `Invoice ID: ${invoice.id}` },
      { text: `Billing month: ${displayMonth(invoice.period)}` },
      { text: `Issued: ${displayDate(invoice.createdAt)}    Due: ${displayDate(invoice.dueDate)}` },
      { text: `Status: ${invoiceStatus(balance, invoice.amount, invoice.dueDate, today)}` },
      { columns: [
        { stack: [{ text: "LANDLORD", style: "heading" }, landlord.name, landlord.email] },
        { stack: [{ text: "BILL TO", style: "heading" }, tenant.name, `Email: ${tenant.email ?? "Not provided"}`, `Phone: ${tenant.phone ?? "Not provided"}`] },
      ], columnGap: 20 },
      { text: "PROPERTY / UNIT", style: "heading" },
      { text: `${unit.property.name} / ${unit.name}`, bold: true },
      { text: unit.property.address },
      { text: "CHARGES", style: "heading" },
      { table: { headerRows: 1, widths: ["*", "auto"], body: [
        [{ text: "DESCRIPTION", style: "label" }, { text: `AMOUNT (${landlord.currency})`, style: "label", alignment: "right" }],
        ["Rent", { text: format(invoice.amount.minus(electricity)), alignment: "right" }],
        [`Electricity (${invoice.electricityUnits} units)`, { text: format(electricity), alignment: "right" }],
      ] }, layout: "lightHorizontalLines" },
      { text: `Previous meter reading: ${invoice.electricityPreviousReading ?? "Not recorded"}    Current meter reading: ${invoice.electricityCurrentReading ?? "Not recorded"}`, margin: [0, 10, 0, 4] },
      ...rateNote,
      { table: { widths: ["*", "auto"], body: [
        [{ text: "Total invoice", bold: true }, { text: format(invoice.amount), alignment: "right", bold: true }],
        ["Paid to date", { text: format(invoice.amount.minus(balance)), alignment: "right" }],
        [{ text: "Outstanding balance", bold: true }, { text: format(balance), alignment: "right", bold: true }],
      ] }, layout: "lightHorizontalLines" },
      { text: "PAYMENT HISTORY", style: "heading" },
      invoice.payments.length ? { table: { headerRows: 1, widths: ["auto", "*", "auto"], body: [
        [{ text: "DATE", style: "label" }, { text: "METHOD", style: "label" }, { text: "AMOUNT", style: "label", alignment: "right" }],
        ...invoice.payments.map((payment): TableCell[] => [displayDate(payment.paidAt), payment.method, { text: format(payment.amount), alignment: "right" }]),
      ] }, layout: "lightHorizontalLines" } : { text: "No payments recorded." },
      { text: `Generated ${displayDate(today)} (Asia/Kolkata). This PDF reflects the latest recorded readings, charges and payments.`, color: "#748197", fontSize: 9, margin: [0, 18, 0, 0] },
    ],
  };
}

export async function renderInvoicePdf(invoice: InvoicePdfData, landlord: InvoiceLandlord) {
  return pdfMake.createPdf(invoicePdfDefinition(invoice, landlord)).getBuffer();
}
