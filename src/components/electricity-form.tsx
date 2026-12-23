"use client";

import { useState } from "react";
import { electricityCharge, electricityReadingsSchema } from "@/lib/electricity";
import { formatMoney } from "@/lib/money";

export function ElectricityForm({ invoiceId, previousReading, currentReading, currency, action }: {
  invoiceId: string; previousReading: number | null; currentReading: number | null;
  currency: string; action: (form: FormData) => Promise<void>;
}) {
  const [previous, setPrevious] = useState(previousReading?.toString() ?? "");
  const [current, setCurrent] = useState(currentReading?.toString() ?? "");
  const result = electricityReadingsSchema.safeParse({ previousReading: previous, currentReading: current });
  const billed = currentReading !== null;
  const previousLocked = previousReading !== null;
  return <form action={action} className="form-grid electricity-form">
    <input type="hidden" name="invoiceId" value={invoiceId} />
    {previousLocked && <input type="hidden" name="previousReading" value={previous} />}
    <label>Previous meter reading<input name="previousReading" type="number" min="0" max="2147483647" step="1" required disabled={currency !== "INR" || previousLocked || billed} value={previous} onChange={(event) => setPrevious(event.target.value)} /></label>
    <label>Current meter reading<input name="currentReading" type="number" min="0" max="2147483647" step="1" required disabled={currency !== "INR"} value={current} onChange={(event) => setCurrent(event.target.value)} /></label>
    <div className="span-two" aria-live="polite">
      {currency !== "INR" ? <p className="hint">Meter billing is available only for INR accounts.</p>
        : result.success ? <p className="hint">Units used: <strong>{result.data.units}</strong> · Electricity charge: <strong>{formatMoney(electricityCharge(result.data.units), currency)}</strong></p>
        : previous && current ? <p className="notice error" role="alert">{result.error.issues[0].message}</p>
          : <p className="hint">Enter both meter readings to calculate consumption and the charge.</p>}
    </div>
    {billed ? <p className="hint span-two">The original previous reading is locked. Enter a new current reading to correct this month&apos;s electricity bill.</p>
      : previousLocked && <p className="hint span-two">The previous reading is carried forward from the last billed reading and is locked.</p>}
    <div className="form-end"><button className="button primary" disabled={currency !== "INR" || !result.success}>{billed ? "Update electricity bill" : "Generate electricity bill"}</button></div>
  </form>;
}
