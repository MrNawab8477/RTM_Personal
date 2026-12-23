import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { dateText, displayDate, displayMonth, indiaDate } from "@/lib/dates";
import { formatMoney, invoiceStatus, outstanding } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { tenantOutstanding } from "@/lib/tenant-balance";
import { tenantMonths } from "@/lib/tenant-months";
import { Table } from "@/components/table";
import { electricityCharge, latestElectricityReading } from "@/lib/electricity";

export const dynamic = "force-dynamic";

export default async function TenantPage({ params }: { params: Promise<{ tenantId: string }> }) {
  const user = await requireUser();
  const { tenantId } = await params;
  const tenant = await db.tenant.findFirst({
    where: { id: tenantId, ownerId: user.id },
    include: { leases: {
      orderBy: { startDate: "desc" },
      include: {
        unit: { include: { property: true } },
        invoices: { orderBy: { period: "desc" }, include: { payments: { orderBy: { paidAt: "desc" } } } },
      },
    } },
  });
  if (!tenant) notFound();
  const format = (amount: Parameters<typeof formatMoney>[0]) => formatMoney(amount, user.currency);
  const today = indiaDate(new Date());
  const invoices = tenant.leases.flatMap((lease) => lease.invoices.map((invoice) => ({ ...invoice, lease })))
    .sort((a, b) => b.period.localeCompare(a.period) || b.dueDate.valueOf() - a.dueDate.valueOf());
  const payments = invoices.flatMap((invoice) => invoice.payments.map((payment) => ({ ...payment, invoice })))
    .sort((a, b) => b.paidAt.valueOf() - a.paidAt.valueOf());
  const months = tenantMonths(invoices);
  const lastReading = latestElectricityReading(invoices);

  return <div className="content-stack">
    <div className="page-heading"><div><Link className="text-button" href="/tenants">Back to tenants</Link><h1>{tenant.name}</h1><p>Tenant details and monthly rent history.</p></div><Link className="button secondary" href={`/tenants?edit=${encodeURIComponent(tenant.id)}`}>Edit tenant</Link></div>
    <section className="panel"><h2>Tenant details</h2><dl className="tenant-details">
      <div><dt>Email</dt><dd>{tenant.email ?? "Not provided"}</dd></div>
      <div><dt>Phone</dt><dd>{tenant.phone ?? "Not provided"}</dd></div>
      <div><dt>Monthly due day</dt><dd>{tenant.dueDay ?? "Not set"}</dd></div>
      <div><dt>Status</dt><dd>{tenant.active ? "Active" : "Inactive"}</dd></div>
      <div><dt>Added</dt><dd>{displayDate(tenant.createdAt)}</dd></div>
      <div><dt>Total outstanding</dt><dd>{format(tenantOutstanding(tenant.leases))}</dd></div>
      <div><dt>Last electricity meter reading</dt><dd>{lastReading?.electricityCurrentReading ?? "Not recorded"}</dd></div>
      <div><dt>Last reading billing month</dt><dd>{lastReading ? displayMonth(lastReading.period) : "Not recorded"}</dd></div>
    </dl></section>
    <section className="panel"><h2>Monthly dues</h2><p className="hint">Based on issued invoices only, including future-dated invoices. A month without an invoice is not shown and does not mean rent is paid.</p>
      <Table columns={["BILLING MONTH", "ELECTRICITY", "TOTAL INVOICED", "PAID", "OUTSTANDING"]} empty="No invoices have been issued for this tenant."
        rows={months.map((month) => [month.period, format(month.electricity), format(month.invoiced), format(month.paid), <strong key="balance">{format(month.balance)}</strong>])} />
    </section>
    <section className="panel"><h2>Leases</h2><Table columns={["PROPERTY / UNIT", "ADDRESS", "TERM", "MONTHLY RENT", "DUE DAY", "STATUS", "ACTIONS"]} empty="No leases assigned."
      rows={tenant.leases.map((lease) => [ `${lease.unit.property.name} / ${lease.unit.name}`, lease.unit.property.address, `${dateText(lease.startDate)} to ${dateText(lease.endDate)}`, format(lease.monthlyRent), lease.dueDay, lease.startDate > today ? "Upcoming" : lease.endDate < today ? "Ended" : "Active", <Link key="edit" className="text-button" href={`/leases?edit=${encodeURIComponent(lease.id)}`}>Edit lease</Link> ])} /></section>
    <section className="panel"><h2>Invoice details</h2><Table columns={["MONTH", "PROPERTY / UNIT", "DUE DATE", "PREVIOUS READING", "CURRENT READING", "UNITS USED", "ELECTRICITY", "TOTAL AMOUNT", "BALANCE", "STATUS", "ACTIONS"]} empty="No invoices yet."
      rows={invoices.map((invoice) => {
        const balance = outstanding(invoice.amount, invoice.payments);
        const status = invoiceStatus(balance, invoice.amount, invoice.dueDate, today);
        return [invoice.period, `${invoice.lease.unit.property.name} / ${invoice.lease.unit.name}`, dateText(invoice.dueDate), invoice.electricityPreviousReading ?? "Not recorded", invoice.electricityCurrentReading ?? "Not recorded", invoice.electricityUnits, format(electricityCharge(invoice.electricityUnits)), format(invoice.amount), format(balance), <span key="status" className={`badge ${status === "Paid" ? "green" : status === "Overdue" ? "red" : "amber"}`}>{status}</span>, <div key="actions" className="row-actions"><Link className="text-button" href={`/electricity?edit=${encodeURIComponent(invoice.id)}`}>Electricity</Link><a className="text-button" href={`/api/invoices/${encodeURIComponent(invoice.id)}/pdf`}>Download PDF</a></div>];
      })} /></section>
    <section className="panel"><h2>Payment history</h2><Table columns={["PAYMENT DATE", "BILLING MONTH", "PROPERTY / UNIT", "METHOD", "AMOUNT"]} empty="No payments recorded."
      rows={payments.map((payment) => [dateText(payment.paidAt), payment.invoice.period, `${payment.invoice.lease.unit.property.name} / ${payment.invoice.lease.unit.name}`, payment.method, format(payment.amount)])} /></section>
  </div>;
}
