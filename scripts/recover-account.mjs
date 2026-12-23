import { Prisma, PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";

class RecoveryCommandError extends Error {}

const emailInput = z.string().trim().email("Enter a valid email address.").max(254, "Email is too long.").transform((value) => value.toLowerCase());
const passwordInput = z.string().min(8, "Password must contain at least 8 characters.")
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, "Password must be at most 72 UTF-8 bytes.");
const usage = "Usage: npm.cmd run account:recover -- --email <account-email>\nPasswords are entered privately in the terminal, not as command-line arguments.";

/** @param {string} email @param {string} password */
export async function resetAccountPassword(email, password) {
  const parsedEmail = emailInput.safeParse(email);
  const parsedPassword = passwordInput.safeParse(password);
  if (!parsedEmail.success) throw new RecoveryCommandError(parsedEmail.error.issues[0].message);
  if (!parsedPassword.success) throw new RecoveryCommandError(parsedPassword.error.issues[0].message);
  const db = new PrismaClient();
  try {
    const user = await db.user.findUnique({
      where: { email: parsedEmail.data }, select: { id: true, authVersion: true, passwordHash: true },
    });
    if (!user) throw new RecoveryCommandError("No account exists with that email. No changes were made.");
    if (!user.passwordHash) throw new RecoveryCommandError("This account uses Google-only sign-in. No changes were made.");
    const updated = await db.user.updateMany({
      where: { id: user.id, email: parsedEmail.data, authVersion: user.authVersion, passwordHash: user.passwordHash },
      data: {
        passwordHash: await hash(parsedPassword.data, 12),
        recoveryAnswer1Hash: null, recoveryAnswer2Hash: null, authVersion: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw new RecoveryCommandError("The account changed during recovery. Retry the command.");
  } finally {
    await db.$disconnect();
  }
}

async function readPasswords() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new RecoveryCommandError("Run recovery interactively in your local terminal. Passwords cannot be piped or supplied as arguments.");
  }
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, callback) {
      if (!hidden) process.stdout.write(chunk);
      callback();
    },
  });
  const terminal = createInterface({ input: process.stdin, output, terminal: true });
  const controller = new AbortController();
  terminal.on("SIGINT", () => controller.abort());
  async function prompt(label) {
    process.stdout.write(label);
    hidden = true;
    try {
      return await terminal.question("", { signal: controller.signal });
    } finally {
      hidden = false;
      process.stdout.write("\n");
    }
  }
  try {
    const password = await prompt("New password (hidden): ");
    const confirmation = await prompt("Confirm new password (hidden): ");
    if (password !== confirmation) throw new RecoveryCommandError("Passwords do not match. No changes were made.");
    return password;
  } finally {
    terminal.close();
    output.end();
  }
}

async function main() {
  let values;
  try {
    ({ values } = parseArgs({ args: process.argv.slice(2), options: { email: { type: "string" }, help: { type: "boolean", short: "h" } }, strict: true }));
  } catch {
    throw new RecoveryCommandError(usage);
  }
  if (values.help) {
    console.log(usage);
    return;
  }
  if (!values.email) throw new RecoveryCommandError(usage);
  const email = emailInput.safeParse(values.email);
  if (!email.success) throw new RecoveryCommandError(email.error.issues[0].message);
  console.log(`Local administrator recovery for ${email.data}. Only run this for an account you administer.`);
  console.log("This resets the password, clears recovery answers and signs out old sessions. Rental data and Google connections are preserved.");
  await resetAccountPassword(email.data, await readPasswords());
  console.log("Password reset successfully. Sign in with the new password, then connect Google and enroll recovery answers in Settings.");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    if (error instanceof Error && error.name === "AbortError") {
      console.error("Recovery cancelled. No changes were made.");
      process.exitCode = 130;
    } else {
      if (error instanceof RecoveryCommandError) console.error(error.message);
      else {
        const code = error instanceof Prisma.PrismaClientKnownRequestError ? ` (${error.code})` : "";
        console.error(`Local recovery failed${code}. Check SQL Server connectivity and database permissions.`);
      }
      process.exitCode = 1;
    }
  });
}
