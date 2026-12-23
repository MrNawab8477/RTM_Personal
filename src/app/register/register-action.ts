"use server";

import { Prisma } from "@prisma/client";
import { hash } from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";

const registration = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  password: z.string().min(8).refine((v) => Buffer.byteLength(v, "utf8") <= 72),
  currency: z.enum(["INR", "USD", "SGD"]),
});

export async function register(form: FormData) {
  const parsed = registration.safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect("/register?error=" + encodeURIComponent("Check your details. Passwords must be at least 8 characters and at most 72 UTF-8 bytes."));
  let error = "";
  try {
    const passwordHash = await hash(parsed.data.password, 12);
    await db.user.create({ data: { name: parsed.data.name, email: parsed.data.email, currency: parsed.data.currency, passwordHash } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") error = "An account with that email already exists.";
    else {
      console.error("Registration failed", e);
      error = "Could not create the account. Check the database connection and try again.";
    }
  }
  if (error) redirect("/register?error=" + encodeURIComponent(error));
  redirect("/login");
}
