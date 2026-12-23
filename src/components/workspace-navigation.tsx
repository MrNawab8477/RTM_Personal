"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  ["Dashboard", "/dashboard", "◫"],
  ["Properties", "/properties", "⌂"],
  ["Tenants", "/tenants", "♙"],
  ["Leases", "/leases", "▤"],
  ["Rent invoices", "/invoices", "▧"],
  ["Payments", "/payments", "◉"],
  ["Electricity", "/electricity", "ϟ"],
  ["Expenses", "/expenses", "◈"],
  ["Reports", "/reports", "▥"],
  ["Settings", "/settings", "⚙"],
];

export function WorkspaceNavigation() {
  const pathname = usePathname();
  return <nav className="nav" aria-label="Workspace">{links.map(([name, href, icon]) =>
    <Link href={href} key={href} aria-current={pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined}>
      <span aria-hidden="true">{icon}</span>{name}
    </Link>
  )}</nav>;
}
