"use client";

import type { FilterRow, FilterValues } from "@/lib/table-filters";

export function TableFilterControls({ columns, data, facetColumns, dateLabel, filters, onChange }: {
  columns: string[]; data: FilterRow[]; facetColumns: number[]; dateLabel?: string;
  filters: FilterValues; onChange: (value: FilterValues) => void;
}) {
  return <div className="table-filters">
    <label>Search<input type="search" value={filters.search} placeholder="Search table..." onChange={(e) => onChange({ ...filters, search: e.target.value })} /></label>
    {facetColumns.map((index) => <label key={index}>{columns[index]}<select value={filters.facets[index] ?? ""} onChange={(e) => onChange({ ...filters, facets: { ...filters.facets, [index]: e.target.value } })}>
      <option value="">All</option>{[...new Set(data.map((row) => row.values[index]).filter(Boolean))].sort().map((value) => <option key={value} value={value}>{value}</option>)}
    </select></label>)}
    {dateLabel && <><label>{dateLabel} from<input type="date" value={filters.from} onChange={(e) => onChange({ ...filters, from: e.target.value })} /></label>
      <label>{dateLabel} to<input type="date" value={filters.to} onChange={(e) => onChange({ ...filters, to: e.target.value })} /></label></>}
    <button type="button" className="button secondary" onClick={() => onChange({ search: "", facets: {}, from: "", to: "" })}>Clear filters</button>
  </div>;
}
