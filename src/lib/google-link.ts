import { createHmac } from "node:crypto";
import { cookies, headers } from "next/headers";
import { NextRequest } from "next/server";
import { decode, encode, getToken } from "next-auth/jwt";
import type { JWT } from "next-auth/jwt";

const cookieName = "rentease.google-link";
const purpose = "google-account-link";

export type GoogleLinkAuthorization = { userId: string; authVersion: number };
type GoogleLinkIntent = { requested: false } | { requested: true; authorization?: GoogleLinkAuthorization };

function configuration() {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Authentication secret is required for Google linking.");
  const origin = new URL(process.env.NEXTAUTH_URL ?? "http://localhost:3000");
  return {
    secret, origin, secure: origin.protocol === "https:",
    linkSecret: createHmac("sha256", secret).update("RentEase:GoogleLink:v1").digest("hex"),
  };
}

export async function authorizeGoogleLink(user: { id: string; authVersion: number }) {
  const { linkSecret, secure } = configuration();
  const ticket = await encode({
    secret: linkSecret, maxAge: 300,
    token: { purpose, userId: user.id, authVersion: user.authVersion },
  });
  (await cookies()).set(cookieName, ticket, {
    httpOnly: true, secure, sameSite: "lax", path: "/api/auth", maxAge: 600,
  });
}

export async function consumeGoogleLinkIntent(): Promise<GoogleLinkIntent> {
  const { secret, linkSecret, origin, secure } = configuration();
  const store = await cookies();
  const callback = store.get(secure ? "__Secure-next-auth.callback-url" : "next-auth.callback-url")?.value;
  const destination = new URL(callback ?? "/", origin);
  const requested = destination.origin === origin.origin && destination.pathname === "/settings" && destination.searchParams.get("googleLinked") === "1";
  const ticket = store.get(cookieName)?.value;
  if (ticket) store.set(cookieName, "", { httpOnly: true, secure, sameSite: "lax", path: "/api/auth", maxAge: 0 });
  if (!requested) return { requested: false };
  if (!ticket) return { requested: true };

  let proof: JWT | null;
  try {
    proof = await decode({ token: ticket, secret: linkSecret });
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    if (typeof code === "string" && [
      "ERR_JWE_DECRYPTION_FAILED", "ERR_JWE_INVALID", "ERR_JWT_EXPIRED",
      "ERR_JWT_CLAIM_VALIDATION_FAILED", "ERR_JWT_INVALID",
    ].includes(code)) return { requested: true };
    throw error;
  }
  if (!proof || proof.purpose !== purpose || typeof proof.userId !== "string" ||
      typeof proof.authVersion !== "number" || !Number.isInteger(proof.authVersion) ||
      typeof proof.exp !== "number" || proof.exp * 1000 <= Date.now()) return { requested: true };
  const session = await getToken({
    req: new NextRequest(origin, { headers: await headers() }), secret, secureCookie: secure,
  });
  if (!session?.sub || session.sub !== proof.userId || (session.authVersion ?? 0) !== proof.authVersion) return { requested: true };
  return { requested: true, authorization: { userId: proof.userId, authVersion: proof.authVersion } };
}
