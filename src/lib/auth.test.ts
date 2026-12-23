import { beforeEach, expect, it, vi } from "vitest";
import type { JWT } from "next-auth/jwt";
import { hash } from "bcryptjs";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(), resolveGoogleAccount: vi.fn(), linkGoogleAccount: vi.fn(), consumeGoogleLinkIntent: vi.fn(),
}));
vi.mock("./db", () => ({ db: { user: { findUnique: mocks.findUnique } } }));
vi.mock("./google-auth", () => ({ resolveGoogleAccount: mocks.resolveGoogleAccount, linkGoogleAccount: mocks.linkGoogleAccount }));
vi.mock("./google-link", () => ({ consumeGoogleLinkIntent: mocks.consumeGoogleLinkIntent }));
import { authOptions, refreshAuthToken } from "./auth";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.consumeGoogleLinkIntent.mockResolvedValue({ requested: false });
});

it("invalidates a session issued before a password reset", async () => {
  mocks.findUnique.mockResolvedValue({ authVersion: 1 });
  const token: JWT = { sub: "owner", authVersion: 0 };
  expect((await refreshAuthToken(token)).sub).toBeUndefined();
});

it("keeps a session when its password version is unchanged", async () => {
  mocks.findUnique.mockResolvedValue({ authVersion: 1 });
  expect((await refreshAuthToken({ sub: "owner", authVersion: 1 })).sub).toBe("owner");
});

it("refreshes profile fields from the database without invalidating a valid session", async () => {
  mocks.findUnique.mockResolvedValue({ authVersion: 2, name: "Updated Owner", email: "updated@example.com" });
  expect(await refreshAuthToken({ sub: "owner", authVersion: 2, name: "Old Owner", email: "old@example.com" })).toEqual({
    sub: "owner", authVersion: 2, name: "Updated Owner", email: "updated@example.com",
  });
});

it("rejects password sign-in for Google-only users and preserves password login", async () => {
  const provider = authOptions.providers.find((item) => item.type === "credentials");
  if (!provider || provider.type !== "credentials" || !provider.options?.authorize) throw new Error("Missing credentials provider");
  const request = { body: {}, query: {}, headers: {}, method: "POST" };
  mocks.findUnique.mockResolvedValue({ id: "google-owner", passwordHash: null });
  expect(await provider.options.authorize({ email: "owner@example.com", password: "local-password" }, request)).toBeNull();
  mocks.findUnique.mockResolvedValue({ id: "owner", name: "Owner", email: "owner@example.com", passwordHash: await hash("local-password", 4), authVersion: 2 });
  expect(await provider.options.authorize({ email: "owner@example.com", password: "local-password" }, request)).toEqual({
    id: "owner", name: "Owner", email: "owner@example.com", authVersion: 2,
  });
});

it("issues Google sessions using the persisted landlord ID and auth version", async () => {
  const signIn = authOptions.callbacks?.signIn;
  const jwt = authOptions.callbacks?.jwt;
  if (!signIn || !jwt) throw new Error("Missing authentication callbacks");
  const user = { id: "google-subject", name: "Google Owner", email: "owner@example.com", image: "https://example.com/photo" };
  const account = { provider: "google", type: "oauth" as const, providerAccountId: "google-subject" };
  const profile = { sub: "google-subject", email: user.email, email_verified: true };
  mocks.resolveGoogleAccount.mockResolvedValue({ ok: true, user: { id: "landlord", name: "Owner", email: user.email, authVersion: 3 } });
  expect(await signIn({ user, account, profile })).toBe(true);
  expect(mocks.resolveGoogleAccount).toHaveBeenCalledWith(profile, "google-subject");
  const started = Date.now();
  const token = await jwt({ token: {}, user, account, trigger: "signIn" });
  expect(token.sub).toBe("landlord");
  expect(token.authVersion).toBe(3);
  expect(token.authProvider).toBe("google");
  expect(token.authenticatedAt).toBeGreaterThanOrEqual(started);
  expect(token.authenticatedAt).toBeLessThanOrEqual(Date.now());
  expect(user.image).toBeNull();
});

it("does not extend Google authentication freshness when refreshing a session", async () => {
  mocks.findUnique.mockResolvedValue({ authVersion: 2, name: "Owner", email: "owner@example.com" });
  const token = await refreshAuthToken({ sub: "owner", authVersion: 2, authProvider: "google", authenticatedAt: 100 });
  expect(token.authProvider).toBe("google");
  expect(token.authenticatedAt).toBe(100);
});

it("returns an explicit login error when Google recovery needs more verification", async () => {
  const signIn = authOptions.callbacks?.signIn;
  if (!signIn) throw new Error("Missing sign-in callback");
  const user = { id: "google-subject", email: "owner@example.com" };
  mocks.resolveGoogleAccount.mockResolvedValue({ ok: false, error: "GoogleRecoveryNeedsVerification" });
  expect(await signIn({ user, account: { provider: "google", type: "oauth", providerAccountId: user.id }, profile: {} })).toBe("/login?error=GoogleRecoveryNeedsVerification");
  expect(user.id).toBe("google-subject");
});

it("logs Google persistence failures and returns a user-visible error", async () => {
  const signIn = authOptions.callbacks?.signIn;
  if (!signIn) throw new Error("Missing sign-in callback");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    mocks.resolveGoogleAccount.mockRejectedValue(new Error("Database unavailable"));
    expect(await signIn({ user: { id: "google-subject" }, account: { provider: "google", type: "oauth", providerAccountId: "google-subject" }, profile: {} })).toBe("/login?error=GoogleSignInFailed");
    expect(log).toHaveBeenCalledWith("Google account sign-in failed", expect.any(Error));
  } finally { log.mockRestore(); }
});

it("enables Google only when both server-side OAuth credentials are configured", async () => {
  try {
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    vi.resetModules();
    const disabled = await import("./auth");
    expect(disabled.googleAuthConfigured).toBe(false);
    expect(disabled.authOptions.providers.some((provider) => provider.id === "google")).toBe(false);
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-secret");
    vi.resetModules();
    const enabled = await import("./auth");
    expect(enabled.googleAuthConfigured).toBe(true);
    expect(enabled.authOptions.providers.some((provider) => provider.id === "google")).toBe(true);
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});

it("links only when an explicit authorized Settings flow is present", async () => {
  const signIn = authOptions.callbacks?.signIn;
  if (!signIn) throw new Error("Missing sign-in callback");
  const authorization = { userId: "existing-owner", authVersion: 2 };
  mocks.consumeGoogleLinkIntent.mockResolvedValue({ requested: true, authorization });
  mocks.linkGoogleAccount.mockResolvedValue({ ok: true, user: { id: "existing-owner", name: "Owner", email: "owner@example.com", authVersion: 2 } });
  const user = { id: "google-subject" };
  expect(await signIn({ user, account: { provider: "google", type: "oauth", providerAccountId: "google-subject" }, profile: {} })).toBe(true);
  expect(mocks.linkGoogleAccount).toHaveBeenCalledWith({}, "google-subject", authorization);
  expect(mocks.resolveGoogleAccount).not.toHaveBeenCalled();
  expect(user.id).toBe("existing-owner");
});

it("does not create or sign in another account when linking authorization expires", async () => {
  const signIn = authOptions.callbacks?.signIn;
  if (!signIn) throw new Error("Missing sign-in callback");
  mocks.consumeGoogleLinkIntent.mockResolvedValue({ requested: true });
  expect(await signIn({ user: { id: "google-subject" }, account: { provider: "google", type: "oauth", providerAccountId: "google-subject" }, profile: {} })).toBe("/settings?googleError=GoogleLinkExpired");
  expect(mocks.linkGoogleAccount).not.toHaveBeenCalled();
  expect(mocks.resolveGoogleAccount).not.toHaveBeenCalled();
});
