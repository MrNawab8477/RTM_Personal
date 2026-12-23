import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Link from "next/link";
import { FlyoutMenu } from "./flyout-menu";

it("starts navigation closed with an accessible menu button and modal close control", () => {
  const html = renderToStaticMarkup(<FlyoutMenu><nav><Link href="/dashboard">Dashboard</Link></nav></FlyoutMenu>);
  expect(html).toContain('aria-expanded="false"');
  const dialog = html.match(/<dialog([^>]*)>/);
  expect(dialog).not.toBeNull();
  expect(dialog![1]).not.toMatch(/\sopen(?:=|\s|$)/);
  expect(dialog![1]).toContain('aria-modal="true"');
  const id = dialog![1].match(/id="([^"]+)"/)![1];
  expect(html).toContain(`aria-controls="${id}"`);
  expect(html).toContain('aria-label="Close navigation menu"');
  expect(html).toContain('href="/dashboard"');
});
