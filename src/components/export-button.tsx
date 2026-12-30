"use client";

import { useState } from "react";
import { createWorkbook, type ExportSheet } from "@/lib/table-export";

export function ExportButton({ sheets, filename, disabled }: { sheets: ExportSheet[]; filename: string; disabled: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setPending(true);
    setError("");
    try {
      const bytes = await createWorkbook(sheets);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (cause) {
      console.error("Excel export failed", cause);
      setError("Could not export the table. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return <div className="table-export">
    <button type="button" className="button secondary" onClick={download} disabled={disabled || pending}>{pending ? "Preparing Excel..." : "Export Excel"}</button>
    {error && <p className="notice error" role="alert">{error}</p>}
  </div>;
}
