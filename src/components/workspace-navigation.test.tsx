import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkspaceNavigation } from "./workspace-navigation";

const mocks = vi.hoisted(() => ({ pathname: "/dashboard" }));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));

it.each([
  ["/dashboard", "/dashboard"],
  ["/tenants/tenant-123", "/tenants"],
  ["/invoices", "/invoices"],
])("highlights only the current section for %s", (pathname, href) => {
  mocks.pathname = pathname;
  const html = renderToStaticMarkup(<WorkspaceNavigation />);
  const activeLinks = html.match(/<a[^>]*aria-current="page"[^>]*>/g) ?? [];
  expect(activeLinks).toHaveLength(1);
  expect(activeLinks[0]).toContain(`href="${href}"`);
  expect(html.match(/<a /g)).toHaveLength(10);
});
