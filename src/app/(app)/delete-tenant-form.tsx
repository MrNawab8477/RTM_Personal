"use client";

import { deleteTenant } from "./actions";

export function DeleteTenantForm({ tenantId, name }: { tenantId: string; name: string }) {
  return <form action={deleteTenant} onSubmit={(event) => {
    if (!window.confirm(`Permanently delete ${name}? Tenants with lease history cannot be deleted.`)) event.preventDefault();
  }}>
    <input type="hidden" name="tenantId" value={tenantId} />
    <button className="text-button danger" type="submit">Delete</button>
  </form>;
}
