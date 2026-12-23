import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { GoogleAuthButton } from "./google-auth-button";

it("disables Google OAuth with an explicit setup message when credentials are missing", () => {
  const html = renderToStaticMarkup(<GoogleAuthButton configured={false} />);
  expect(html).toMatch(/<button[^>]*disabled=""/);
  expect(html).toContain("Google sign-in is not configured");
});

it("makes Google OAuth available without replacing email/password sign-in", () => {
  const html = renderToStaticMarkup(<GoogleAuthButton configured />);
  expect(html).not.toContain('disabled=""');
  expect(html).toContain("Continue with Google");
  expect(html).toContain("or use email and password");
  expect(html).toContain("First-time recovery disables the old password and recovery answers");
  expect(html).toContain("Your rental data stays unchanged");
});
