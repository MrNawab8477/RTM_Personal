import { Prisma } from "@prisma/client";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { dateText, displayDate, displayMonth, indiaDate } from "@/lib/dates";
import { formatMoney, invoiceStatus, outstanding } from "@/lib/money";
import { requireUser } from "@/lib/session";
import { tenantOutstanding } from "@/lib/tenant-balance";
import { addExpense, addInvoice, addLease, addPayment, addProperty, addTenant, addUnit, editLease, editProperty, editTenant, generateAllDueInvoices, saveElectricity, setTenantStatus } from "../actions";
import { DeleteTenantForm } from "../delete-tenant-form";
import { Table } from "@/components/table";
import { TenantInvoiceTable } from "@/components/tenant-invoice-table";
import { financialFilterError, matchesFinancialRecord, type FinancialFilters } from "@/lib/table-filters";
import { electricityCharge, electricityRate, latestElectricityReading } from "@/lib/electricity";
import { ElectricityForm } from "@/components/electricity-form";
import { PaymentForm } from "@/components/payment-form";
import type { TenantInvoiceRecord } from "@/lib/tenant-invoices";

export const dynamic = "force-dynamic";

const headings: Record<string, [string, string]> = {
  dashboard: ["Dashboard", "A clear view of your rental portfolio."],
  properties: ["Properties", "Keep your properties and units organized."],
  tenants: ["Tenants", "Manage the people who call your properties home."],
  leases: ["Leases", "Connect tenants to units and track rental terms."],
  invoices: ["Rent invoices", "Generate and track rent for each billing month."],
  payments: ["Payments", "Record payments and monitor outstanding balances."],
  electricity: ["Electricity", "Add electricity consumption to each tenant's monthly invoice."],
  expenses: ["Expenses", "Keep track of your property spending."],
  reports: ["Reports", "A financial snapshot based on your recorded transactions."],
};

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="panel"><div className="panel-heading"><h2>{title}</h2></div>{children}</section>;
}

function Status({ value }: { value: string }) {
  return <span className={`badge ${value === "Paid" ? "green" : value === "Overdue" ? "red" : "amber"}`}>{value}</span>;
}

function invoiceRecord(invoice: Prisma.InvoiceGetPayload<{
  include: { payments: true; lease: { include: { tenant: true; unit: { include: { property: true } } } } };
}>, today: Date): TenantInvoiceRecord {
  return {
    id: invoice.id, tenantId: invoice.lease.tenantId, tenantName: invoice.lease.tenant.name,
    propertyUnit: `${invoice.lease.unit.property.name} · ${invoice.lease.unit.name}`,
    period: invoice.period, dueDate: dateText(invoice.dueDate), amount: invoice.amount.toFixed(2),
    balance: outstanding(invoice.amount, invoice.payments).toFixed(2),
    status: invoiceStatus(outstanding(invoice.amount, invoice.payments), invoice.amount, invoice.dueDate, today),
    electricityUnits: invoice.electricityUnits,
    electricityPreviousReading: invoice.electricityPreviousReading, electricityCurrentReading: invoice.electricityCurrentReading,
  };
}

export default async function SectionPage({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<{ error?: string; success?: string; edit?: string } & FinancialFilters> }) {
  const { section } = await params;
  if (!headings[section]) notFound();
  const user = await requireUser();
  const messages = await searchParams;
  const filterError = financialFilterError(messages);
  const financialFilters = filterError ? {} : messages;
  const format = (amount: Prisma.Decimal) => formatMoney(amount, user.currency);
  const now = indiaDate(new Date());
  let content: React.ReactNode;

  if (section === "properties") {
    const properties = await db.property.findMany({ where: { ownerId: user.id }, include: { units: true }, orderBy: { createdAt: "desc" } });
    const editing = properties.find((p) => p.id === messages.edit);
    content = <>
      {editing && <Panel title="Edit property"><form action={editProperty} className="form-grid">
        <input type="hidden" name="propertyId" value={editing.id} />
        <label>Property name<input name="name" required maxLength={150} defaultValue={editing.name} /></label>
        <label>Property type<input name="type" required maxLength={50} defaultValue={editing.type} /></label>
        <label className="span-two">Address<input name="address" required maxLength={500} defaultValue={editing.address} /></label>
        <div className="row-actions"><button className="button primary">Save changes</button><Link className="text-button" href="/properties">Cancel</Link></div>
      </form></Panel>}
      <div className="two-forms"><Panel title="Add a property"><form action={addProperty} className="form-grid">
        <label>Property name<input name="name" required maxLength={150} placeholder="e.g. Lakeview Apartments" /></label>
        <label>Property type<input name="type" required maxLength={50} placeholder="e.g. Apartment" /></label>
        <label className="span-two">Address<input name="address" required maxLength={500} placeholder="Full property address" /></label>
        <label>First unit<input name="unit" required maxLength={100} placeholder="e.g. Unit 101" /></label>
        <div className="form-end"><button className="button primary">Add property</button></div>
      </form></Panel>
      <Panel title="Add another unit"><form action={addUnit} className="form-stack">
        <label>Property<select name="propertyId" required defaultValue=""><option value="" disabled>Select property</option>{properties.map((p) => <option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
        <label>Unit name<input name="name" required maxLength={100} placeholder="e.g. Unit 102" /></label>
        <button className="button secondary" disabled={!properties.length}>Add unit</button>
      </form></Panel></div>
      <Panel title={`Your properties · ${properties.length}`}><Table columns={["PROPERTY", "ADDRESS", "TYPE", "UNITS", "ACTIONS"]} empty="No properties yet. Add your first property above." rows={properties.map((p) => [<strong key="name">{p.name}</strong>, p.address, p.type, p.units.map((u) => u.name).join(", "), <Link key="edit" className="text-button" href={`/properties?edit=${encodeURIComponent(p.id)}`}>Edit</Link>])} /></Panel>
    </>;
  } else if (section === "tenants") {
    const tenants = await db.tenant.findMany({
      where: { ownerId: user.id },
      include: { leases: { include: { unit: { include: { property: true } }, invoices: { include: { payments: true } } } } },
      orderBy: { createdAt: "desc" },
    });
    const editing = tenants.find((t) => t.id === messages.edit);
    content = <>{editing && <Panel title="Edit tenant"><form action={editTenant} className="form-grid three">
      <input type="hidden" name="tenantId" value={editing.id} />
      <label>Full name<input name="name" required maxLength={150} defaultValue={editing.name} /></label>
      <label>Email (optional)<input name="email" type="email" maxLength={254} defaultValue={editing.email ?? ""} /></label>
      <label>Phone (optional)<input name="phone" maxLength={50} defaultValue={editing.phone ?? ""} /></label>
      <label>Monthly due day<input name="dueDay" type="number" min="1" max="31" required defaultValue={editing.dueDay ?? ""} /></label>
      <div className="form-end row-actions"><button className="button primary">Save changes</button><Link className="text-button" href="/tenants">Cancel</Link></div>
    </form><p className="hint">Changes to the due day apply to future invoices on all of this tenant&apos;s leases. Existing invoices stay unchanged.</p></Panel>}
    <Panel title="Add a tenant"><form action={addTenant} className="form-grid three">
      <label>Full name<input name="name" required maxLength={150} /></label>
      <label>Email (optional)<input name="email" type="email" maxLength={254} /></label>
      <label>Phone (optional)<input name="phone" maxLength={50} /></label>
      <label>Monthly due day<input name="dueDay" type="number" min="1" max="31" required placeholder="1–31" /></label>
      <div><button className="button primary">Add tenant</button></div>
    </form></Panel><Panel title={`Your tenants · ${tenants.length}`}><p className="hint tenant-hint">Outstanding includes all unpaid invoice balances, including future-dated invoices. Inactive tenants keep their history but cannot be assigned a new lease.</p><Table columns={["NAME", "EMAIL", "PHONE", "PROPERTY", "DUE DAY", "OUTSTANDING", "STATUS", "ACTIONS"]} empty="No tenants yet. Add a tenant to get started." rows={tenants.map((t) => {
      const balance = tenantOutstanding(t.leases);
      return [
        <Link key="name" className="text-button" href={`/tenants/${encodeURIComponent(t.id)}`}>{t.name}</Link>, t.email ?? "—", t.phone ?? "—", [...new Set(t.leases.map((l) => l.unit.property.name))].join(", ") || "Not assigned", t.dueDay ?? "Not set", format(balance),
        <span key="status" className={`badge ${t.active ? "green" : "neutral"}`}>{t.active ? "Active" : "Inactive"}</span>,
        <div className="row-actions" key="actions"><Link className="text-button" href={`/tenants?edit=${encodeURIComponent(t.id)}`}>Edit</Link><form action={setTenantStatus}>
          <input type="hidden" name="tenantId" value={t.id} /><input type="hidden" name="status" value={t.active ? "inactive" : "active"} />
          <button className="text-button" type="submit">{t.active ? "Deactivate" : "Activate"}</button>
        </form><DeleteTenantForm tenantId={t.id} name={t.name} /></div>,
      ];
    })} /></Panel></>;
  } else if (section === "leases") {
    const [tenants, units, leases] = await Promise.all([
      db.tenant.findMany({ where: { ownerId: user.id }, orderBy: { name: "asc" } }),
      db.unit.findMany({ where: { property: { ownerId: user.id } }, include: { property: true }, orderBy: { name: "asc" } }),
      db.lease.findMany({ where: { ownerId: user.id }, include: { tenant: true, unit: { include: { property: true } }, _count: { select: { invoices: true } } }, orderBy: { startDate: "desc" } }),
    ]);
    const eligible = tenants.filter((t) => t.active && t.dueDay !== null);
    const editing = leases.find((l) => l.id === messages.edit);
    const locked = Boolean(editing?._count.invoices);
    content = <>{editing && <Panel title="Edit lease"><form action={editLease} className="form-grid three">
      <input type="hidden" name="leaseId" value={editing.id} />
      {locked && <><input type="hidden" name="tenantId" value={editing.tenantId} /><input type="hidden" name="unitId" value={editing.unitId} /></>}
      <label>Tenant<select name="tenantId" required defaultValue={editing.tenantId} disabled={locked}>{tenants.map((t) => <option value={t.id} key={t.id} disabled={t.id !== editing.tenantId && (!t.active || t.dueDay === null)}>{t.name}{t.dueDay === null ? " · due day not set" : ""}</option>)}</select></label>
      <label>Property & unit<select name="unitId" required defaultValue={editing.unitId} disabled={locked}>{units.map((u) => <option value={u.id} key={u.id}>{u.property.name} · {u.name}</option>)}</select></label>
      <label>Monthly rent ({user.currency})<input name="monthlyRent" type="number" min="0.01" step="0.01" required defaultValue={editing.monthlyRent.toFixed(2)} /></label>
      <label>Start date<input name="startDate" type="date" required defaultValue={dateText(editing.startDate)} /></label>
      <label>End date<input name="endDate" type="date" required defaultValue={dateText(editing.endDate)} /></label>
      <div className="form-end row-actions"><button className="button primary">Save changes</button><Link className="text-button" href="/leases">Cancel</Link></div>
    </form><p className="hint">Existing invoices stay unchanged. Once invoiced, the tenant and unit cannot be changed and invoiced months must remain within the lease.</p></Panel>}
    <Panel title="Create a lease"><form action={addLease} className="form-grid three">
      <label>Tenant<select name="tenantId" required defaultValue=""><option disabled value="">Select tenant</option>{eligible.map((t) => <option value={t.id} key={t.id}>{t.name} · due day {t.dueDay}</option>)}</select></label>
      <label>Property & unit<select name="unitId" required defaultValue="" disabled={!units.length}><option disabled value="">{units.length ? "Select unit" : "No units available"}</option>{units.map((u) => <option value={u.id} key={u.id}>{u.property.name} · {u.name}</option>)}</select><Link className="inline-link" href="/properties">{units.length ? "Manage properties and units" : "Add a property and its first unit"}</Link></label>
      <label>Monthly rent ({user.currency})<input name="monthlyRent" type="number" min="0.01" step="0.01" required /></label>
      <label>Start date<input name="startDate" type="date" required /></label>
      <label>End date<input name="endDate" type="date" required /></label>
      <div><button className="button primary" disabled={!eligible.length || !units.length}>Create lease</button></div>
    </form><p className="hint">A unit can be shared by multiple tenants. Each lease uses the tenant&apos;s monthly due day.</p>{(!eligible.length || !units.length) && <p className="hint">A property with a unit and an active tenant with a due day are required to create a lease. Set due days on the Tenants page.</p>}</Panel>
    <Panel title={`Your leases · ${leases.length}`}><Table columns={["TENANT", "PROPERTY / UNIT", "TERM", "MONTHLY RENT", "DUE DAY", "STATUS", "ACTIONS"]} empty="No leases yet." rows={leases.map((l) => [<strong key="name">{l.tenant.name}</strong>, `${l.unit.property.name} · ${l.unit.name}`, `${dateText(l.startDate)} – ${dateText(l.endDate)}`, format(l.monthlyRent), l.dueDay, l.startDate > now ? "Upcoming" : l.endDate < now ? "Ended" : "Active", <Link key="edit" className="text-button" href={`/leases?edit=${encodeURIComponent(l.id)}`}>Edit</Link>])} /></Panel></>;
  } else if (section === "electricity") {
    const invoices = await db.invoice.findMany({
      where: { ownerId: user.id },
      include: { payments: true, lease: { include: { tenant: true, unit: { include: { property: true } } } } },
      orderBy: { dueDate: "desc" },
    });
    const selected = invoices.find((invoice) => invoice.id === messages.edit);
    const previousInvoice = selected ? latestElectricityReading(
      invoices.filter((invoice) => invoice.lease.tenantId === selected.lease.tenantId), selected.period,
    ) : undefined;
    const previousReading = selected?.electricityPreviousReading ?? previousInvoice?.electricityCurrentReading ?? null;
    content = <>
      <Panel title="Select a tenant invoice"><form method="get" action="/electricity" className="form-grid">
        <label>Monthly invoice<select key={selected?.id ?? "select"} name="edit" required defaultValue={selected?.id ?? ""}><option value="" disabled>Select invoice</option>
          {invoices.map((invoice) => <option key={invoice.id} value={invoice.id}>{invoice.lease.tenant.name} · {displayMonth(invoice.period)} · {invoice.lease.unit.property.name} / {invoice.lease.unit.name}</option>)}
        </select></label><div className="form-end"><button className="button secondary" disabled={!invoices.length}>Select invoice</button></div>
      </form><p className="hint">Generate the monthly rent invoice first. Electricity is charged at ₹{electricityRate} per whole consumed unit and included in the invoice total.</p></Panel>
      {messages.edit && !selected && <p className="notice error" role="alert">Invoice not found.</p>}
      {user.currency !== "INR" && <p className="notice error" role="alert">Electricity billing at ₹{electricityRate} per unit is available only for INR accounts. Currency conversion is not configured.</p>}
      {selected && <Panel title={`Electricity for ${selected.lease.tenant.name} · ${displayMonth(selected.period)}`}>
        <ElectricityForm key={`${selected.id}:${previousReading}:${selected.electricityCurrentReading}`} action={saveElectricity}
          invoiceId={selected.id} previousReading={previousReading} currentReading={selected.electricityCurrentReading} currency={user.currency} />
        <p className="hint">Units used = current reading − previous reading, at ₹{electricityRate} per unit. Enter the first previous reading manually. Later invoices automatically carry forward and lock the last billed current reading as their previous reading.</p>
        <p className="hint">Saved electricity: {format(electricityCharge(selected.electricityUnits))}. The previous reading stays locked after billing; you can correct the current reading. Updating replaces this invoice&apos;s electricity charge without duplication. Other invoices stay unchanged. Equal readings mean zero consumption; the revised total must cover payments already received.</p>
      </Panel>}
      <Panel title="Tenant electricity bills"><TenantInvoiceTable variant="electricity" invoices={invoices.map((invoice) => invoiceRecord(invoice, now))}
        currency={user.currency} empty="No invoices yet. Generate a rent invoice to add electricity." /></Panel>
    </>;
  } else if (section === "invoices" || section === "payments" || section === "dashboard" || section === "reports") {
    const allInvoices = await db.invoice.findMany({ where: { ownerId: user.id }, include: { payments: true, lease: { include: { tenant: true, unit: { include: { property: true } } } } }, orderBy: { dueDate: "desc" } });
    const summary = section === "dashboard" || section === "reports";
    const invoices = summary ? allInvoices.filter((i) => matchesFinancialRecord({
      text: `${i.lease.tenant.name} ${i.lease.unit.property.name} ${i.lease.unit.name}`,
      propertyId: i.lease.unit.propertyId, date: dateText(i.dueDate), month: i.period,
      status: invoiceStatus(outstanding(i.amount, i.payments), i.amount, i.dueDate, now),
    }, financialFilters)) : allInvoices;
    const invoiceRows = invoices.map((i) => {
      const balance = outstanding(i.amount, i.payments);
      return [<strong key="tenant">{i.lease.tenant.name}</strong>, `${i.lease.unit.property.name} · ${i.lease.unit.name}`, i.period, dateText(i.dueDate), format(electricityCharge(i.electricityUnits)), format(i.amount), format(balance), <Status key="status" value={invoiceStatus(balance, i.amount, i.dueDate, now)} />, <a key="pdf" className="text-button" href={`/api/invoices/${encodeURIComponent(i.id)}/pdf`}>Download PDF</a>];
    });
    const invoiceData = invoices.map((invoice) => invoiceRecord(invoice, now));
    if (section === "invoices") {
      const leases = await db.lease.findMany({ where: { ownerId: user.id }, include: { tenant: true, unit: { include: { property: true } } }, orderBy: { startDate: "desc" } });
      content = <><Panel title="Generate all due invoices"><form action={generateAllDueInvoices}>
        <button className="button primary">Generate all due invoices</button>
      </form><p className="hint">Creates missing invoices for your leases due on or before today in the current month only. Existing invoices are skipped.</p></Panel>
      <Panel title="Generate an invoice"><form action={addInvoice} className="form-grid three">
        <label>Lease<select name="leaseId" required defaultValue=""><option disabled value="">Select lease</option>{leases.map((l) => <option value={l.id} key={l.id}>{l.tenant.name} · {l.unit.property.name} / {l.unit.name} ({displayDate(l.startDate)} to {displayDate(l.endDate)})</option>)}</select></label>
        <label>Billing month<input name="period" type="month" defaultValue={dateText(now).slice(0, 7)} required /></label>
        <div className="form-end"><button className="button primary" disabled={!leases.length}>Generate invoice</button></div>
      </form><p className="hint">Invoices are generated automatically on their due date while the app is running. You can also generate one manually. One invoice is allowed per lease and billing month. <Link className="text-button" href="/electricity">Add electricity units</Link></p></Panel>
      <Panel title={`Invoices · ${invoices.length}`}><TenantInvoiceTable variant="compact" invoices={invoiceData} currency={user.currency} empty="No invoices yet. Generate one for a lease above." /></Panel></>;
    } else if (section === "payments") {
      const tenants = await db.tenant.findMany({ where: { ownerId: user.id }, select: { id: true, name: true }, orderBy: { name: "asc" } });
      const paymentRows = invoices.flatMap((i) => i.payments.map((p) => ({ payment: p, invoice: i }))).sort((a, b) => b.payment.paidAt.valueOf() - a.payment.paidAt.valueOf());
      content = <><Panel title="Record a payment"><PaymentForm key={`${messages.edit}:${messages.month}:${paymentRows.length}`} action={addPayment}
        tenants={tenants} invoices={invoiceData} currency={user.currency} today={dateText(now)}
        initialTenantId={messages.edit} initialPeriod={messages.month} /></Panel>
        <Panel title={`Payment history · ${paymentRows.length}`}><Table columns={["DATE", "TENANT", "PROPERTY", "BILLING MONTH", "METHOD", "AMOUNT"]} empty="No payments recorded yet." rows={paymentRows.map(({ payment: p, invoice: i }) => [dateText(p.paidAt), i.lease.tenant.name, i.lease.unit.property.name, i.period, p.method, <strong key="amount">{format(p.amount)}</strong>])} /></Panel></>;
    } else {
      const [allProperties, allTenants, allLeases, allExpenses] = await Promise.all([
        db.property.findMany({ where: { ownerId: user.id }, include: { units: true } }),
        db.tenant.findMany({ where: { ownerId: user.id }, include: { leases: { select: { unit: { select: { propertyId: true } } } } } }),
        db.lease.findMany({ where: { ownerId: user.id }, include: { tenant: true, unit: { include: { property: true } } } }),
        db.expense.findMany({ where: { ownerId: user.id }, include: { property: true } }),
      ]);
      const month = financialFilters.month || dateText(now).slice(0, 7);
      const reference = financialFilters.month ? new Date(`${month}-01T00:00:00.000Z`) : now;
      const properties = allProperties.filter((p) => (!financialFilters.property || p.id === financialFilters.property) &&
        (!financialFilters.q || `${p.name} ${p.address}`.toLowerCase().includes(financialFilters.q.trim().toLowerCase())));
      const tenants = allTenants.filter((t) => (!financialFilters.property || t.leases.some((l) => l.unit.propertyId === financialFilters.property)) &&
        (!financialFilters.q || t.name.toLowerCase().includes(financialFilters.q.trim().toLowerCase()))).length;
      const leases = allLeases.filter((l) => l.startDate <= reference && l.endDate >= reference &&
        (!financialFilters.property || l.unit.propertyId === financialFilters.property) &&
        (!financialFilters.q || `${l.tenant.name} ${l.unit.property.name} ${l.unit.name}`.toLowerCase().includes(financialFilters.q.trim().toLowerCase())));
      const monthlyInvoices = invoices.filter((i) => i.period === month);
      const monthPayments = allInvoices.flatMap((i) => i.payments.filter((p) => matchesFinancialRecord({
        text: `${i.lease.tenant.name} ${i.lease.unit.property.name} ${i.lease.unit.name}`,
        propertyId: i.lease.unit.propertyId, date: dateText(p.paidAt), month: dateText(p.paidAt).slice(0, 7),
        status: invoiceStatus(outstanding(i.amount, i.payments), i.amount, i.dueDate, now),
      }, financialFilters))).filter((p) => dateText(p.paidAt).startsWith(month));
      const monthExpenses = allExpenses.filter((e) => matchesFinancialRecord({
        text: `${e.property.name} ${e.category} ${e.note ?? ""}`,
        propertyId: e.propertyId, date: dateText(e.date), month: dateText(e.date).slice(0, 7),
      }, financialFilters) && dateText(e.date).startsWith(month));
      const sum = (values: Prisma.Decimal[]) => values.reduce((a, b) => a.plus(b), new Prisma.Decimal(0));
      const collected = sum(monthPayments.map((p) => p.amount));
      const spent = sum(monthExpenses.map((e) => e.amount));
      const pending = sum(invoices.map((i) => outstanding(i.amount, i.payments)));
      const cards = section === "dashboard"
        ? [["Properties", String(properties.length), "Matching property / search", "⌂"], ["Active tenants", String(new Set(leases.map((l) => l.tenantId)).size), `${tenants} matching tenants in total`, "♙"], [`Collected · ${displayMonth(month)}`, format(collected), "Payments received", "↗"], ["Outstanding rent", format(pending), "Matching invoices", "◷"]]
        : [[`Invoiced · ${displayMonth(month)}`, format(sum(monthlyInvoices.map((i) => i.amount))), "Based on billing month", "▧"], [`Collected · ${displayMonth(month)}`, format(collected), "Based on payment date", "↗"], [`Expenses · ${displayMonth(month)}`, format(spent), "Based on expense date", "↘"], ["Net cash flow", format(collected.minus(spent)), "Collected less expenses", "▥"]];
      content = <><div className="stats">{cards.map(([label, value, sub, icon]) => <div className="stat" key={label}><div className="stat-head"><span>{label}</span><b>{icon}</b></div><strong>{value}</strong><small>{sub}</small></div>)}</div>
      <Panel title="Filter summary and invoices"><form className="table-filters" method="get" action={`/${section}`}>
        <label>Search<input name="q" defaultValue={messages.q ?? ""} placeholder="Tenant, property or unit" /></label>
        <label>Property<select name="property" defaultValue={messages.property ?? ""}><option value="">All</option>{allProperties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Month<input type="month" name="month" defaultValue={messages.month ?? ""} /></label>
        <label>From<input type="date" name="from" defaultValue={messages.from ?? ""} /></label>
        <label>To<input type="date" name="to" defaultValue={messages.to ?? ""} /></label>
        <label>Invoice status<select name="status" defaultValue={messages.status ?? ""}><option value="">All</option>{["Paid", "Partially paid", "Unpaid", "Overdue"].map((s) => <option key={s}>{s}</option>)}</select></label>
        <button className="button primary">Apply filters</button><Link className="button secondary" href={`/${section}`}>Clear filters</Link>
      </form><p className="hint">Financial totals follow these filters. Invoices use billing month / due date; receipts and expenses use transaction date. Cash flow defaults to the current month. Property and occupancy counts use property / search only; occupancy is as of the selected month&apos;s first day (today if no month selected). Invoice status filters receipts by invoice status but does not filter expenses.</p></Panel>
      {section === "dashboard" && <div className="overview"><Panel title="Portfolio overview"><div className="overview-grid"><div><strong>{properties.reduce((n, p) => n + p.units.length, 0)}</strong><span>Total units</span></div><div><strong>{new Set(leases.map((l) => l.unitId)).size}</strong><span>Occupied units</span></div><div><strong>{invoices.filter((i) => invoiceStatus(outstanding(i.amount, i.payments), i.amount, i.dueDate, now) === "Overdue").length}</strong><span>Overdue invoices</span></div></div></Panel>
      <Panel title={displayMonth(month)}><div className="summary-line"><span>Rent invoiced</span><strong>{format(sum(monthlyInvoices.map((i) => i.amount)))}</strong></div><div className="summary-line"><span>Expenses</span><strong>{format(spent)}</strong></div><div className="summary-line"><span>Net cash flow</span><strong>{format(collected.minus(spent))}</strong></div></Panel></div>}
      <Panel title="Matching invoices">{section === "dashboard" ?
        <TenantInvoiceTable variant="compact" invoices={invoiceData} currency={user.currency} controls={false} empty="No invoice activity matches these filters." /> :
        <Table controls={false} columns={["TENANT", "PROPERTY / UNIT", "MONTH", "DUE", "ELECTRICITY", "TOTAL AMOUNT", "BALANCE", "STATUS", "ACTIONS"]} rows={invoiceRows} empty="No invoice activity matches these filters." />}</Panel></>;
    }
  } else {
    const [properties, expenses] = await Promise.all([
      db.property.findMany({ where: { ownerId: user.id }, orderBy: { name: "asc" } }),
      db.expense.findMany({ where: { ownerId: user.id }, include: { property: true }, orderBy: { date: "desc" } }),
    ]);
    content = <><Panel title="Record an expense"><form action={addExpense} className="form-grid three">
      <label>Property<select name="propertyId" required defaultValue=""><option disabled value="">Select property</option>{properties.map((p) => <option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
      <label>Category<select name="category">{["Electricity", "Water", "Maintenance", "Repairs", "Property tax", "Insurance", "Cleaning", "Other"].map((c) => <option key={c}>{c}</option>)}</select></label>
      <label>Amount ({user.currency})<input type="number" name="amount" min="0.01" step="0.01" required /></label>
      <label>Date<input type="date" name="date" defaultValue={dateText(now)} required /></label>
      <label>Note (optional)<input name="note" maxLength={500} /></label>
      <div className="form-end"><button className="button primary" disabled={!properties.length}>Record expense</button></div>
    </form></Panel><Panel title={`Expenses · ${expenses.length}`}><Table columns={["DATE", "PROPERTY", "CATEGORY", "NOTE", "AMOUNT"]} empty="No expenses recorded yet." rows={expenses.map((e) => [dateText(e.date), e.property.name, e.category, e.note ?? "—", <strong key="amount">{format(e.amount)}</strong>])} /></Panel></>;
  }

  return <><div className="page-heading"><div><p className="eyebrow">YOUR WORKSPACE</p><h1>{headings[section][0]}</h1><p>{headings[section][1]}</p></div><div className="date-pill">{displayDate(now)} <span>IST</span></div></div>
    {messages.error && <p className="notice error" role="alert">{messages.error}</p>}
    {(section === "dashboard" || section === "reports") && filterError && <p className="notice error" role="alert">{filterError} Filters were not applied.</p>}
    {messages.success && <p className="notice success" role="status">{messages.success}</p>}
    <div className="content-stack">{content}</div>
  </>;
}
