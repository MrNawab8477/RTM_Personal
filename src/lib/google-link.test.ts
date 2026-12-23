import { beforeEach, afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ values: new Map<string, string>(), set: vi.fn(), getToken: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => mocks.values.has(name) ? { value: mocks.values.get(name) } : undefined,
    set: mocks.set,
  }),
  headers: async () => new Headers(),
}));
vi.mock("next-auth/jwt", async (importOriginal) => ({
  ...await importOriginal<typeof import("next-auth/jwt")>(), getToken: mocks.getToken,
}));
import { authorizeGoogleLink, consumeGoogleLinkIntent } from "./google-link";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.values.clear();
  vi.stubEnv("NEXTAUTH_SECRET", "unit-test-authentication-secret-only");
  vi.stubEnv("NEXTAUTH_URL", "http://127.0.0.1:3000");
  mocks.set.mockImplementation((name, value) => mocks.values.set(name, value));
  mocks.getToken.mockResolvedValue({ sub: "owner", authVersion: 2 });
  mocks.values.set("next-auth.callback-url", "http://127.0.0.1:3000/settings?googleLinked=1");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("uses an HTTP-only ticket for the same signed-in account and consumes it once", async () => {
  await authorizeGoogleLink({ id: "owner", authVersion: 2 });
  expect(mocks.set).toHaveBeenCalledWith("rentease.google-link", expect.any(String), {
    httpOnly: true, secure: false, sameSite: "lax", path: "/api/auth", maxAge: 600,
  });
  expect(await consumeGoogleLinkIntent()).toEqual({ requested: true, authorization: { userId: "owner", authVersion: 2 } });
  expect(await consumeGoogleLinkIntent()).toEqual({ requested: true });
});

it.each([null, { sub: "another-owner", authVersion: 2 }, { sub: "owner", authVersion: 3 }])("rejects absent, switched or invalidated sessions", async (session) => {
  await authorizeGoogleLink({ id: "owner", authVersion: 2 });
  mocks.getToken.mockResolvedValue(session);
  expect(await consumeGoogleLinkIntent()).toEqual({ requested: true });
});

it("rejects an altered ticket and a ticket older than five minutes", async () => {
  mocks.values.set("rentease.google-link", "altered-ticket");
  expect(await consumeGoogleLinkIntent()).toEqual({ requested: true });
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T09:00:00Z"));
  await authorizeGoogleLink({ id: "owner", authVersion: 2 });
  vi.setSystemTime(new Date("2026-12-23T09:05:01Z"));
  expect(await consumeGoogleLinkIntent()).toEqual({ requested: true });
});

it("does not interpret normal Google sign-in as linking even if a ticket remains", async () => {
  await authorizeGoogleLink({ id: "owner", authVersion: 2 });
  mocks.values.set("next-auth.callback-url", "http://127.0.0.1:3000/dashboard");
  expect(await consumeGoogleLinkIntent()).toEqual({ requested: false });
  expect(mocks.values.get("rentease.google-link")).toBe("");
});

it("uses secure cookies and the secure callback cookie on HTTPS", async () => {
  vi.stubEnv("NEXTAUTH_URL", "https://rentease.example");
  mocks.values.set("__Secure-next-auth.callback-url", "https://rentease.example/settings?googleLinked=1");
  await authorizeGoogleLink({ id: "owner", authVersion: 2 });
  expect(mocks.set.mock.calls[0][2].secure).toBe(true);
  expect(await consumeGoogleLinkIntent()).toEqual({ requested: true, authorization: { userId: "owner", authVersion: 2 } });
});
