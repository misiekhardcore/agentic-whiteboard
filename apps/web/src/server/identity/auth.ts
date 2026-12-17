import { envValue, optional } from "@v2/config/env/read";
import { schema } from "@v2/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { jwt, organization } from "better-auth/plugins";

import { database } from "../database";

import { identityStore } from "./identityStore";
import { sendIdentityMail } from "./mail";
import { identityMembershipOf } from "./membershipOf";
import { resolveAccountMembership } from "./resolveAccountMembership";

export function appOrigin(): string {
  return optional(process.env, "WEB_URL", "http://localhost:3000").replace(/\/$/, "");
}

const SOCIAL_PROVIDERS = {
  github: { id: "GITHUB_CLIENT_ID", secret: "GITHUB_CLIENT_SECRET" },
  google: { id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET" },
} as const;

export type SocialProviderName = keyof typeof SOCIAL_PROVIDERS;

function socialProviderCredentials(name: SocialProviderName) {
  const { id, secret } = SOCIAL_PROVIDERS[name];
  const clientId = envValue(process.env, id);
  const clientSecret = envValue(process.env, secret);

  return clientId === undefined || clientSecret === undefined ? null : { clientId, clientSecret };
}

export function socialProviderConfigured(name: SocialProviderName): boolean {
  return socialProviderCredentials(name) !== null;
}

const github = socialProviderCredentials("github");
const google = socialProviderCredentials("google");

const socialProviders = {
  ...(github === null ? {} : { github }),
  ...(google === null ? {} : { google }),
};

export const auth = betterAuth({
  database: drizzleAdapter(database, { provider: "pg", schema }),
  secret: envValue(process.env, "BETTER_AUTH_SECRET"),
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
        definePayload: async ({ user, session }) => {
          const activeOrganizationId: unknown = session.activeOrganizationId;
          const activeId = typeof activeOrganizationId === "string" ? activeOrganizationId : null;
          const store = identityStore();
          const { account, membership } = await resolveAccountMembership({
            userId: user.id,
            personName: user.name,
            activeOrganizationId: activeId,
            membership: async (organizationId, userId) => {
              const row = await store.membership(organizationId, userId);
              return row === null ? null : identityMembershipOf(row);
            },
          });

          return {
            accountId: account.id,
            memberId: membership?.memberId ?? null,
          };
        },
      },
    }),
    nextCookies(),
  ],
});
