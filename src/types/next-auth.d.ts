import "next-auth";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    authVersion?: number;
  }
  interface Session {
    user: { id: string; authProvider?: string; authenticatedAt?: number } & DefaultSession["user"];
  }

}

declare module "next-auth/jwt" {
  interface JWT {
    authVersion?: number;
    authProvider?: string;
    authenticatedAt?: number;
  }
}
