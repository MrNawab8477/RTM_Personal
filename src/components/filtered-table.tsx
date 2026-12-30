"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { matchesTableFilters, type FilterRow, type FilterValues } from "@/lib/table-filters";
import { tableExportSheet } from "@/lib/table-export";
import { ExportButton } from "./export-button";
import { TableFilterControls } from "./table-filter-controls";

export function FilteredTable({ columns, rows, data, empty, facetColumns, dateLabel, controls = true }: {
  columns: string[]; rows: ReactNode[][]; data: FilterRow[]; empty: string;
  facetColumns: number[]; dateLabel?: string; controls?: boolean;
}) {
  const [filters, setFilters] = useState<FilterValues>({ search: "", facets: {}, from: "", to: "" });
  const invalidRange = Boolean(filters.from && filters.to && filters.from > filters.to);
  const visible = rows.map((row, index) => ({ row, index })).filter(({ index }) => matchesTableFilters(data[index], filters));
  return <>
    {controls && <TableFilterControls columns={columns} data={data} facetColumns={facetColumns} dateLabel={dateLabel} filters={filters} onChange={setFilters} />}
    {invalidRange && <p className="notice error" role="alert">The start date must not be after the end date.</p>}
    {controls && <p className="hint table-count" role="status">{visible.length} of {rows.length} rows</p>}
    <ExportButton sheets={[tableExportSheet(columns, visible.map(({ index }) => data[index].values))]}
      filename={`${columns.filter((column) => column !== "ACTIONS").slice(0, 3).join("-").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.xlsx`} disabled={!visible.length} />
    {!visible.length ? <div className="empty"><p>{rows.length ? "No rows match these filters." : empty}</p></div> :
      <div className="table-wrap"><table><thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>
        {visible.map(({ row, index }) => <tr key={index}>{row.map((cell, i) => <td key={i}>{cell}</td>)}</tr>)}
      </tbody></table></div>}
  </>;
}
