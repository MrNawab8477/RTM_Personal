import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { compare, hash } from "bcryptjs";
import { z } from "zod";
import { db } from "./db";

export const recoveryQuestions = [
  "What was the name of your first teacher?",
  "What is a memorable place known only to you?",
];

export const passwordInput = z.string().min(8, "Use at least 8 characters.")
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, "Passwords must be at most 72 UTF-8 bytes.");

const answerInput = z.string().trim().min(8, "Use private answers of at least 8 characters.")
  .max(200, "Answers must be at most 200 characters.");

export const recoveryFields = {
  answer1: answerInput,
  answer2: answerInput,
};

export function answerDigest(answer: string) {
  return createHash("sha256").update(answer.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()).digest("hex");
}

const dummyHash = hash(randomBytes(32).toString("hex"), 12);
export const recoveryFailure = "Could not verify your recovery details. Check your answers, ensure recovery is enrolled, or wait 15 minutes if you have tried repeatedly.";

export async function reserveRecoveryAttempt(identifier: string, now = new Date()) {
  const key = createHash("sha256").update(identifier).digest("hex");
  for (let retry = 0; retry < 3; retry++) {
    try {
      return await db.$transaction(async (tx) => {
        const limit = await tx.recoveryLimit.findUnique({ where: { key } });
        if (!limit || limit.expiresAt <= now) {
          await tx.recoveryLimit.upsert({
            where: { key },
            create: { key, attempts: 1, expiresAt: new Date(now.getTime() + 15 * 60_000) },
            update: { attempts: 1, expiresAt: new Date(now.getTime() + 15 * 60_000) },
          });
          return true;
        }
        if (limit.attempts >= 5) return false;
        await tx.recoveryLimit.update({ where: { key }, data: { attempts: { increment: 1 } } });
        return true;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (retry < 2 && error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) continue;
      throw error;
    }
  }
  throw new Error("Could not reserve a recovery attempt.");
}

export async function resetWithAnswers(email: string, answer1: string, answer2: string, password: string) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!(await reserveRecoveryAttempt(`reset:${normalizedEmail}`))) return false;
  const user = await db.user.findUnique({ where: { email: normalizedEmail } });
  if (user && !(await reserveRecoveryAttempt(`reset-account:${user.id}`))) return false;
  const fallback = await dummyHash;
  const [first, second] = await Promise.all([
    compare(answerDigest(answer1), user?.recoveryAnswer1Hash ?? fallback),
    compare(answerDigest(answer2), user?.recoveryAnswer2Hash ?? fallback),
  ]);
  if (!user?.passwordHash || !user.recoveryAnswer1Hash || !user.recoveryAnswer2Hash || !first || !second) return false;
  const passwordHash = await hash(password, 12);
  const result = await db.user.updateMany({
    where: {
      id: user.id, authVersion: user.authVersion, passwordHash: user.passwordHash,
      recoveryAnswer1Hash: user.recoveryAnswer1Hash, recoveryAnswer2Hash: user.recoveryAnswer2Hash,
    },
    data: { passwordHash, recoveryAnswer1Hash: null, recoveryAnswer2Hash: null, authVersion: { increment: 1 } },
  });
  return result.count === 1;
}

export async function enrollRecovery(userId: string, currentPassword: string, answer1: string, answer2: string) {
  if (!(await reserveRecoveryAttempt(`enroll:${userId}`))) return false;
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user?.passwordHash || !(await compare(currentPassword, user.passwordHash))) return false;
  const [first, second] = await Promise.all([hash(answerDigest(answer1), 12), hash(answerDigest(answer2), 12)]);
  const result = await db.user.updateMany({
    where: { id: user.id, passwordHash: user.passwordHash, authVersion: user.authVersion },
    data: { recoveryAnswer1Hash: first, recoveryAnswer2Hash: second },
  });
  return result.count === 1;
}
