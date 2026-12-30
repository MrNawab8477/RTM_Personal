"use client";

import { Fragment, useId, useState } from "react";
import Link from "next/link";
import { Prisma } from "@prisma/client";
import { displayDate, displayMonth, parseDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { groupTenantInvoices, invoiceFilterRow, type TenantInvoiceRecord } from "@/lib/tenant-invoices";
import type { FilterValues } from "@/lib/table-filters";
import { TableFilterControls } from "./table-filter-controls";
import { electricityCharge, electricityRate } from "@/lib/electricity";
import { invoiceExportSheets } from "@/lib/table-export";
import { ExportButton } from "./export-button";

const detailColumns = ["TENANT", "PROPERTY / UNIT", "MONTH", "DUE", "AMOUNT", "BALANCE", "STATUS"];

export function TenantInvoiceTable({ invoices, currency, controls = true, empty, variant = "rent" }: {
  invoices: TenantInvoiceRecord[]; currency: string; controls?: boolean; empty: string; variant?: "rent" | "electricity" | "compact";
}) {
  const [filters, setFilters] = useState<FilterValues>({ search: "", facets: {}, from: "", to: "" });
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const prefix = useId();
  const groups = groupTenantInvoices(invoices, filters);
  const format = (amount: Prisma.Decimal) => formatMoney(amount, currency);
  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  return <>
    {controls && <TableFilterControls columns={detailColumns} data={invoices.map(invoiceFilterRow)} facetColumns={[1, 2, 6]} dateLabel="Due date" filters={filters} onChange={setFilters} />}
    {filters.from && filters.to && filters.from > filters.to && <p className="notice error" role="alert">The start date must not be after the end date.</p>}
    <p className="hint table-count" role="status">{groups.length} tenants · {groups.reduce((total, group) => total + group.invoices.length, 0)} invoices</p>
    <p className="hint table-count">Totals and expanded details include matching invoices only. Expand a tenant to see each monthly due.</p>
    <ExportButton sheets={invoiceExportSheets(groups, currency, variant)} filename={`${variant === "electricity" ? "electricity" : "tenant"}-invoices.xlsx`} disabled={!groups.length} />
    {!groups.length ? <div className="empty"><p>{invoices.length ? "No invoices match these filters." : empty}</p></div> :
      <div className="table-wrap"><table className="tenant-invoice-table"><thead><tr><th>DETAILS</th><th>TENANT</th><th>PROPERTY / UNIT</th><th>INVOICES</th>{variant === "electricity" && <><th>UNITS USED</th><th>ELECTRICITY</th></>}<th>{variant === "electricity" ? "TOTAL BILL" : "TOTAL AMOUNT"}</th><th>PAID</th><th>OUTSTANDING</th></tr></thead><tbody>
        {groups.map((group) => {
          const open = expanded.has(group.tenantId);
          const id = `${prefix}-${group.tenantId}`;
          const unitsUsed = group.invoices.reduce((total, invoice) => total.plus(invoice.electricityUnits), new Prisma.Decimal(0));
          return <Fragment key={group.tenantId}>
            <tr className="tenant-summary-row"><td><button type="button" className="expand-button" aria-label={`${open ? "Collapse" : "Expand"} invoices for ${group.tenantName}`} aria-expanded={open} aria-controls={id} onClick={() => toggle(group.tenantId)}>{open ? "▾" : "▸"}</button></td>
              <td><Link className="text-button" href={`/tenants/${encodeURIComponent(group.tenantId)}`}>{group.tenantName}</Link></td>
              <td>{[...new Set(group.invoices.map((invoice) => invoice.propertyUnit))].join(", ")}</td>
              <td>{group.invoices.length} ({group.invoices.filter((invoice) => new Prisma.Decimal(invoice.balance).gt(0)).length} unpaid)</td>
              {variant === "electricity" && <><td>{unitsUsed.toString()}</td><td>{format(unitsUsed.times(electricityRate))}</td></>}
              <td>{format(group.amount)}</td><td>{format(group.paid)}</td><td><strong>{format(group.balance)}</strong></td>
            </tr>
            <tr id={id} hidden={!open} className="tenant-invoice-details"><td colSpan={variant === "electricity" ? 9 : 7}><table aria-label={`Invoice details for ${group.tenantName}`}><thead><tr><th>MONTH</th>{variant !== "compact" && <th>PROPERTY / UNIT</th>}<th>DUE DATE</th><th>RENT</th>{variant !== "compact" && <><th>PREVIOUS READING</th><th>CURRENT READING</th></>}<th>UNITS USED</th><th>ELECTRICITY</th><th>TOTAL AMOUNT</th><th>PAID</th><th>BALANCE</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>
              {group.invoices.map((invoice) => {
                const amount = new Prisma.Decimal(invoice.amount);
                const balance = new Prisma.Decimal(invoice.balance);
                const units = invoice.electricityUnits;
                const electricity = electricityCharge(units);
                return <tr key={invoice.id}><td>{displayMonth(invoice.period)}</td>{variant !== "compact" && <td>{invoice.propertyUnit}</td>}<td>{displayDate(parseDate(invoice.dueDate))}</td><td>{format(amount.minus(electricity))}</td>{variant !== "compact" && <><td>{invoice.electricityPreviousReading ?? "Not recorded"}</td><td>{invoice.electricityCurrentReading ?? "Not recorded"}</td></>}<td>{units}</td><td>{format(electricity)}</td><td>{format(amount)}</td><td>{format(amount.minus(balance))}</td><td>{format(balance)}</td>
                  <td><span className={`badge ${invoice.status === "Paid" ? "green" : invoice.status === "Overdue" ? "red" : "amber"}`}>{invoice.status}</span></td><td><div className="row-actions"><Link className="text-button" href={`/electricity?edit=${encodeURIComponent(invoice.id)}`}>{variant === "electricity" ? invoice.electricityCurrentReading !== null ? "Update reading" : "Add readings" : "Electricity"}</Link><a className="text-button" href={`/api/invoices/${encodeURIComponent(invoice.id)}/pdf`}>Download PDF</a></div></td></tr>;
              })}
            </tbody></table></td></tr>
          </Fragment>;
        })}
      </tbody></table></div>}
  </>;
}
