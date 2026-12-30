import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FilteredTable } from "./filtered-table";

const state = vi.hoisted(() => ({
  filters: { search: "", facets: {} as Record<string, string>, from: "", to: "" },
  exportProps: undefined as { sheets: { rows: string[][] }[]; disabled: boolean } | undefined,
}));

vi.mock("react", async (importOriginal) => ({
  ...await importOriginal<typeof import("react")>(),
  useState: () => [state.filters, () => {}],
}));

vi.mock("./export-button", () => ({
  ExportButton: (props: typeof state.exportProps) => {
    state.exportProps = props;
    return null;
  },
}));

beforeEach(() => {
  state.filters = { search: "alex", facets: {}, from: "", to: "" };
  state.exportProps = undefined;
});

it("exports only visible rows even when local filter controls are hidden", () => {
  const html = renderToStaticMarkup(<FilteredTable
    columns={["NAME", "ACTIONS"]} rows={[["Alex", "Edit"], ["Blake", "Edit"]]}
    data={[{ text: "Alex", values: ["Alex", ""] }, { text: "Blake", values: ["Blake", ""] }]}
    empty="No rows" facetColumns={[]} controls={false}
  />);
  expect(html).toContain("Alex");
  expect(html).not.toContain("Blake");
  expect(state.exportProps?.sheets[0].rows).toEqual([["Alex"]]);
  expect(state.exportProps?.disabled).toBe(false);
});

it("disables export when no rows match", () => {
  state.filters.search = "missing";
  renderToStaticMarkup(<FilteredTable columns={["NAME"]} rows={[["Alex"]]}
    data={[{ text: "Alex", values: ["Alex"] }]} empty="No rows" facetColumns={[]} />);
  expect(state.exportProps?.sheets[0].rows).toEqual([]);
  expect(state.exportProps?.disabled).toBe(true);
});
