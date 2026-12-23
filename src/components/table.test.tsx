import { expect, it } from "vitest";
import { Table } from "./table";
import { matchesTableFilters } from "@/lib/table-filters";

it("formats date cells while keeping inclusive ISO range filters working", () => {
  const table = Table({
    columns: ["TERM", "MONTH"], rows: [["2026-12-01 to 2027-01-31", "2026-12"]], empty: "No rows",
  });
  expect(table.props.rows[0]).toEqual(["01 Dec 2026 to 31 Jan 2027", "Dec 2026"]);
  expect(matchesTableFilters(table.props.data[0], { search: "Dec", facets: { 1: "Dec 2026" }, from: "2027-01-31", to: "2027-01-31" })).toBe(true);
  expect(matchesTableFilters(table.props.data[0], { search: "", facets: {}, from: "2027-02-01", to: "" })).toBe(false);
});
