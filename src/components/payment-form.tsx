"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { displayMonth } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { tenantPaymentDues } from "@/lib/payment-dues";
import type { TenantInvoiceRecord } from "@/lib/tenant-invoices";
import { Table } from "./table";

function SubmitPayment({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return <button className="button primary" disabled={disabled || pending}>{pending ? "Recording payment..." : "Record payment"}</button>;
}

export function PaymentForm({ tenants, invoices, currency, today, initialTenantId = "", initialPeriod = "", action }: {
  tenants: { id: string; name: string }[]; invoices: TenantInvoiceRecord[]; currency: string; today: string;
  initialTenantId?: string; initialPeriod?: string; action: (form: FormData) => Promise<void>;
}) {
  const [tenantId, setTenantId] = useState(initialTenantId);
  const [period, setPeriod] = useState(
    tenantPaymentDues(invoices, initialTenantId).months.some((month) => month.period === initialPeriod) ? initialPeriod : "",
  );
  const [amount, setAmount] = useState("");
  const dues = tenantPaymentDues(invoices, tenantId);
  const selectedMonth = dues.months.find((month) => month.period === period);
  const format = (value: Parameters<typeof formatMoney>[0]) => formatMoney(value, currency);
  return <>
    <form action={action} className="form-grid three">
      <label>Tenant<select name="tenantId" required value={tenantId} onChange={(event) => { setTenantId(event.target.value); setPeriod(""); setAmount(""); }}>
        <option value="" disabled>Select tenant</option>{tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
      </select></label>
      <label>Payment for month<select name="period" required disabled={!dues.months.length} value={period} onChange={(event) => { setPeriod(event.target.value); setAmount(""); }}>
        <option value="" disabled>Select billing month</option>{dues.months.map((month) => <option key={month.period} value={month.period}>{displayMonth(month.period)} · {format(month.balance)} due</option>)}
      </select></label>
      <label>Amount ({currency})<input name="amount" type="number" min="0.01" step="0.01" max={selectedMonth?.balance.toFixed(2)} required disabled={!selectedMonth} value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <label>Payment date<input name="paidAt" type="date" required defaultValue={today} /></label>
      <label>Method<input name="method" maxLength={50} required placeholder="e.g. Bank transfer" /></label>
      <div className="form-end"><SubmitPayment disabled={!selectedMonth} /></div>
    </form>
    <p className="hint">Payments apply only to the selected billing month, oldest unpaid invoice first. A payment may create multiple invoice payment entries. Amounts include electricity charges.</p>
    {tenantId ? <>
      <dl className="tenant-details" aria-live="polite">
        <div><dt>Total tenant outstanding</dt><dd>{format(dues.total)}</dd></div>
        <div><dt>Selected month due</dt><dd>{selectedMonth ? format(selectedMonth.balance) : "Select a billing month"}</dd></div>
      </dl>
      <h3>All monthly dues</h3>
      <p className="hint">Includes all issued unpaid invoices, including future-dated invoices. Table filters do not change the tenant&apos;s total or the payment month.</p>
      <Table key={tenantId} columns={["BILLING MONTH", "PROPERTY / UNIT", "OUTSTANDING"]} empty="This tenant has no outstanding invoices."
        rows={dues.months.map((month) => [month.period, [...month.properties].join(", "), format(month.balance)])} />
    </> : <p className="hint">Select a tenant to see all outstanding dues and available payment months.</p>}
  </>;
}
