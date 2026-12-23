import { compare } from "bcryptjs";
import type { NextAuthOptions } from "next-auth";
import type { JWT } from "next-auth/jwt";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import { db } from "./db";
import { linkGoogleAccount, resolveGoogleAccount } from "./google-auth";
import { consumeGoogleLinkIntent } from "./google-link";

const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
export const googleAuthConfigured = Boolean(googleClientId && googleClientSecret);

export async function refreshAuthToken(token: JWT) {
  if (token.sub) {
    const current = await db.user.findUnique({ where: { id: token.sub }, select: { authVersion: true, name: true, email: true } });
    if (!current || current.authVersion !== (token.authVersion ?? 0)) delete token.sub;
    else {
      token.name = current.name;
      token.email = current.email;
    }
  }
  return token;
}

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login", error: "/login" },
  providers: [
    CredentialsProvider({
      name: "Email and password",
      credentials: { email: { label: "Email", type: "email" }, password: { label: "Password", type: "password" } },
      async authorize(credentials) {
        if (!credentials?.email || !credentials.password || credentials.email.length > 254 || Buffer.byteLength(credentials.password, "utf8") > 72) return null;
        const user = await db.user.findUnique({ where: { email: credentials.email.trim().toLowerCase() } });
        if (!user?.passwordHash || !(await compare(credentials.password, user.passwordHash))) return null;
        return { id: user.id, name: user.name, email: user.email, authVersion: user.authVersion };
      },
    }),
    ...(googleAuthConfigured ? [GoogleProvider({
      clientId: googleClientId, clientSecret: googleClientSecret,
      authorization: { params: { scope: "openid email profile", prompt: "select_account" } },
    })] : []),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider !== "google") return true;
      let linking = false;
      try {
        const intent = await consumeGoogleLinkIntent();
        linking = intent.requested;
        if (intent.requested && !intent.authorization) return "/settings?googleError=GoogleLinkExpired";
        const result = intent.requested && intent.authorization
          ? await linkGoogleAccount(profile, account.providerAccountId, intent.authorization)
          : await resolveGoogleAccount(profile, account.providerAccountId);
        if (!result.ok) return linking ? `/settings?googleError=${result.error}` : `/login?error=${result.error}`;
        user.id = result.user.id;
        user.name = result.user.name;
        user.email = result.user.email;
        user.authVersion = result.user.authVersion;
        user.image = null;
        return true;
      } catch (error) {
        console.error("Google account sign-in failed", error);
        return linking ? "/settings?googleError=GoogleLinkFailed" : "/login?error=GoogleSignInFailed";
      }
    },
    async jwt({ token, user, account }) {
      if (user) {
        token.sub = user.id;
        token.authVersion = user.authVersion;
        token.authProvider = account?.provider;
        token.authenticatedAt = Date.now();
      } else await refreshAuthToken(token);
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub ?? "";
        session.user.authProvider = token.authProvider;
        session.user.authenticatedAt = token.authenticatedAt;
      }
      return session;
    },
  },
};
