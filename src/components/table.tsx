import { isValidElement, type ReactNode } from "react";
import { FilteredTable } from "./filtered-table";
import { displayDate, displayMonth, parseDate } from "@/lib/dates";

function textContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join(" ");
  if (isValidElement<{ children?: ReactNode; value?: string }>(node)) {
    return node.props.children !== undefined ? textContent(node.props.children) : node.props.value ?? "";
  }
  return "";
}

export function Table({ columns, rows, empty, controls = true }: {
  columns: string[]; rows: ReactNode[][]; empty: string; controls?: boolean;
}) {
  const facetColumns = columns.flatMap((column, index) =>
    /^(PROPERTY(?: \/ UNIT)?|STATUS|CATEGORY|TYPE|METHOD|MONTH|BILLING MONTH|DUE DAY)$/.test(column) ? [index] : []);
  const dateIndex = columns.findIndex((column) => /^(DATE|DUE|DUE DATE|PAYMENT DATE|TERM)$/.test(column));
  const displayRows = rows.map((row) => row.map((cell, index) => {
    if (typeof cell !== "string") return cell;
    if (index === dateIndex) return cell.replace(/\d{4}-\d{2}-\d{2}/g, (value) => displayDate(parseDate(value)));
    if (/^(MONTH|BILLING MONTH)$/.test(columns[index]) && /^\d{4}-\d{2}$/.test(cell)) return displayMonth(cell);
    return cell;
  }));
  const data = rows.map((row, rowIndex) => {
    const rawValues = row.map((cell, index) => columns[index] === "ACTIONS" ? "" : textContent(cell));
    const values = displayRows[rowIndex].map((cell, index) => columns[index] === "ACTIONS" ? "" : textContent(cell));
    const dates = dateIndex >= 0 ? rawValues[dateIndex].match(/\d{4}-\d{2}-\d{2}/g) ?? [] : [];
    return { text: `${values.join(" ")} ${rawValues.join(" ")}`, values, from: dates[0], to: dates.at(-1) };
  });
  return <FilteredTable columns={columns} rows={displayRows} data={data} empty={empty} facetColumns={facetColumns}
    dateLabel={dateIndex < 0 ? undefined : columns[dateIndex] === "TERM" ? "Lease overlap" : columns[dateIndex]} controls={controls} />;
}
