import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const mocks = vi.hoisted(() => ({ requireUser: vi.fn(), findGoogleAccount: vi.fn() }));
vi.mock("@/lib/session", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/db", () => ({ db: { googleAccount: { findUnique: mocks.findGoogleAccount } } }));
vi.mock("./actions", () => ({ saveRecovery: vi.fn(), saveProfile: vi.fn(), prepareGoogleLink: vi.fn(), deleteAccount: vi.fn() }));
import SettingsPage from "./page";
const profile = { id: "owner", name: "Owner", email: "owner@example.com" };
beforeEach(() => vi.resetAllMocks());

it("explains Google-managed recovery without showing an unusable local password form", async () => {
  mocks.requireUser.mockResolvedValue({ ...profile, passwordHash: null });
  const html = renderToStaticMarkup(await SettingsPage({ searchParams: Promise.resolve({}) }));
  expect(html).toContain("Google sign-in");
  expect(html).toContain("Manage password changes and recovery through your Google account");
  expect(html).not.toContain('name="currentPassword"');
  expect(html).toContain("Save profile");
  expect(html).toContain("readOnly");
  expect(html).toContain("Your Google account email is read-only here");
});

it("keeps recovery enrollment for password accounts", async () => {
  mocks.requireUser.mockResolvedValue({ ...profile, passwordHash: "local-hash" });
  const html = renderToStaticMarkup(await SettingsPage({ searchParams: Promise.resolve({}) }));
  expect(html).toContain("Security questions");
  expect(html).toContain('name="currentPassword"');
  expect(html).toContain('name="answer1"');
  expect(html).toContain("Connect Google");
  expect(html).toContain('value="Owner"');
  expect(html).toContain('value="owner@example.com"');
  expect(html).not.toContain("readOnly");
});

it("shows a connected password account without replacing its recovery settings", async () => {
  mocks.requireUser.mockResolvedValue({ ...profile, passwordHash: "local-hash" });
  mocks.findGoogleAccount.mockResolvedValue({ id: "google-subject" });
  const html = renderToStaticMarkup(await SettingsPage({ searchParams: Promise.resolve({ googleLinked: "1" }) }));
  expect(html).toContain("Your existing account and rental data are unchanged");
  expect(html).toContain("You can sign in with Google or your existing password");
  expect(html).not.toContain("Current password to connect Google");
  expect(html).toContain("Security questions");
});

it("shows profile-save confirmation separately from recovery confirmation", async () => {
  mocks.requireUser.mockResolvedValue({ ...profile, passwordHash: "local-hash" });
  const html = renderToStaticMarkup(await SettingsPage({ searchParams: Promise.resolve({ profileSaved: "1" }) }));
  expect(html).toContain("Profile updated.");
  expect(html).not.toContain("Recovery questions saved.");
});

it("shows enrolled answers as read-only masks without rendering hashes or editable fake answers", async () => {
  mocks.requireUser.mockResolvedValue({
    ...profile, passwordHash: "local-hash", recoveryAnswer1Hash: "stored-first-answer-hash", recoveryAnswer2Hash: "stored-second-answer-hash",
  });
  const html = renderToStaticMarkup(await SettingsPage({ searchParams: Promise.resolve({}) }));
  expect(html).toContain("Status: Enrolled");
  expect(html).toContain("Saved answers");
  expect(html.match(/value="\*{8}"/g)).toHaveLength(2);
  expect(html.match(/Answer saved/g)).toHaveLength(2);
  expect(html).toContain("Replace answers");
  expect(html).not.toContain('name="answer1"');
  expect(html).not.toContain('name="answer2"');
  expect(html).not.toContain("stored-first-answer-hash");
  expect(html).not.toContain("stored-second-answer-hash");
});

it("shows partial saved-answer state without claiming full enrollment", async () => {
  mocks.requireUser.mockResolvedValue({ ...profile, passwordHash: "local-hash", recoveryAnswer1Hash: "stored-first-answer-hash", recoveryAnswer2Hash: null });
  const html = renderToStaticMarkup(await SettingsPage({ searchParams: Promise.resolve({}) }));
  expect(html).toContain("Status: Not enrolled");
  expect(html.match(/value="\*{8}"/g)).toHaveLength(1);
  expect(html).toContain("Answer not saved");
  expect(html).toContain('placeholder="Not set"');
  expect(html).not.toContain("stored-first-answer-hash");
});

it("provides logout and a separate irreversible deletion section without opening confirmation automatically", async () => {
  mocks.requireUser.mockResolvedValue({ ...profile, passwordHash: "local-hash" });
  const html = renderToStaticMarkup(await SettingsPage({ searchParams: Promise.resolve({}) }));
  expect(html).toContain("Log out");
  expect(html).toContain("Delete account");
  expect(html).toContain("Other landlords");
  expect(html).not.toContain('name="confirmationEmail"');
  expect(html).not.toContain("Permanently delete account");
});
