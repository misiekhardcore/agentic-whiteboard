import { schema } from "@v2/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { jwt, organization } from "better-auth/plugins";

import { database } from "../database";

import { sendIdentityMail } from "./mail";

export function appOrigin(): string {
  return (process.env.WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

const socialProviders = {
  ...(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET
    ? {
        github: {
          clientId: process.env.GITHUB_CLIENT_ID,
          clientSecret: process.env.GITHUB_CLIENT_SECRET,
        },
      }
    : {}),
  ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        },
      }
    : {}),
};

export const auth = betterAuth({
  database: drizzleAdapter(database, { provider: "pg", schema }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: appOrigin(),
  trustedOrigins: [appOrigin()],
  socialProviders,
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["github", "google"],
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendIdentityMail({ to: user.email, subject: "Verify your email address", url });
    },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendIdentityMail({ to: user.email, subject: "Reset your password", url });
    },
  },
  plugins: [
    organization({
      requireEmailVerificationOnInvitation: true,
      sendInvitationEmail: async ({ id, email, organization }) => {
        await sendIdentityMail({
          to: email,
          subject: `Join ${organization.name}`,
          url: `${appOrigin()}/invite/${id}`,
        });
      },
    }),
    jwt({
      jwks: { keyPairConfig: { alg: "EdDSA", crv: "Ed25519" } },
      jwt: {
        issuer: appOrigin(),
        audience: appOrigin(),
        definePayload: ({ user, session }) => {
          const activeOrganizationId: unknown = session.activeOrganizationId;

          return {
            accountId: typeof activeOrganizationId === "string" ? activeOrganizationId : user.id,
          };
        },
      },
    }),
    nextCookies(),
  ],
});
