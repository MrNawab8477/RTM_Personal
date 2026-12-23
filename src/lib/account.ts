import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { db } from "./db";

type AccountConfirmation = { id: string; email: string; authVersion: number; passwordHash: string | null };

export async function deleteOwnedAccount(confirmed: AccountConfirmation): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: confirmed.id }, select: { id: true, email: true, authVersion: true, passwordHash: true },
        });
        if (!user || user.authVersion !== confirmed.authVersion || user.passwordHash !== confirmed.passwordHash || user.email !== confirmed.email) return false;
        const ownerId = user.id;
        await tx.payment.deleteMany({ where: { invoice: { ownerId } } });
        await tx.invoice.deleteMany({ where: { ownerId } });
        await tx.lease.deleteMany({ where: { ownerId } });
        await tx.tenant.deleteMany({ where: { ownerId } });
        await tx.expense.deleteMany({ where: { ownerId } });
        await tx.unit.deleteMany({ where: { property: { ownerId } } });
        await tx.property.deleteMany({ where: { ownerId } });
        await tx.googleAccount.deleteMany({ where: { userId: ownerId } });
        const identifiers = [
          `reset:${user.email.trim().toLowerCase()}`, `reset-account:${ownerId}`, `enroll:${ownerId}`,
          `google-link:${ownerId}`, `profile-email:${ownerId}`, `delete-account:${ownerId}`,
        ];
        await tx.recoveryLimit.deleteMany({ where: { key: { in: identifiers.map((value) => createHash("sha256").update(value).digest("hex")) } } });
        const deleted = await tx.user.deleteMany({ where: { id: ownerId, authVersion: user.authVersion } });
        if (deleted.count !== 1) throw new Error("Account deletion did not remove the confirmed user.");
        return true;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (attempt < 2 && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") continue;
      throw error;
    }
  }
  throw new Error("Could not complete account deletion.");
}
