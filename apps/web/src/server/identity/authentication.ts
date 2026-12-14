import type { RateLimitStore } from "@v2/db";
import { APIError } from "better-auth/api";

import { appOrigin, auth } from "./auth";
import { authErrorMessage } from "./authErrorMessage";
import { clientIp } from "./clientIp";
import { createSlidingWindowLimiter } from "./rateLimit";
import type { WindowRule } from "./rateLimit";
import { rateLimitStore } from "./rateLimitStore";

export type AuthResult = { ok: true } | { ok: false; error: string };

export type SignedInResult = { ok: true; userId: string } | { ok: false; error: string };

const FIFTEEN_MINUTES = 15 * 60 * 1_000;
const HOUR = 60 * 60 * 1_000;

const SIGN_IN_ADDRESS: WindowRule = {
  action: "sign-in-address",
  limit: 5,
  windowMs: FIFTEEN_MINUTES,
};
const SIGN_IN_IP: WindowRule = { action: "sign-in-ip", limit: 20, windowMs: FIFTEEN_MINUTES };
const SIGN_UP_ADDRESS: WindowRule = { action: "sign-up-address", limit: 5, windowMs: HOUR };
const SIGN_UP_IP: WindowRule = { action: "sign-up-ip", limit: 10, windowMs: HOUR };
const RESET_ADDRESS: WindowRule = { action: "reset-address", limit: 3, windowMs: FIFTEEN_MINUTES };
const RESET_IP: WindowRule = { action: "reset-ip", limit: 10, windowMs: FIFTEEN_MINUTES };
const RESET_TOKEN: WindowRule = { action: "reset-token", limit: 3, windowMs: FIFTEEN_MINUTES };

function normalizedEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function spend(
  attempts: { rule: WindowRule; key: string }[],
  now: number,
  store: RateLimitStore,
): Promise<{ ok: false; error: string } | null> {
  for (const attempt of attempts) {
    const result = await createSlidingWindowLimiter(attempt.rule, store).check(attempt.key, now);
    if (!result.allowed) {
      const wait =
        result.retryAfterSeconds >= 60
          ? `${Math.ceil(result.retryAfterSeconds / 60)} minute(s)`
          : `${result.retryAfterSeconds} second(s)`;
      return { ok: false, error: `Too many attempts. Try again in ${wait}.` };
    }
  }

  return null;
}

function codeOf(error: unknown): string | undefined {
  if (!(error instanceof APIError)) return undefined;
  const body: unknown = error.body;
  if (typeof body !== "object" || body === null || !("code" in body)) return undefined;
  const code = body.code;
  return typeof code === "string" ? code : undefined;
}

function refusal(error: unknown, fallback: string): { ok: false; error: string } {
  console.error(
    "[identity] authentication call failed:",
    error instanceof Error ? error.message : error,
  );
  return { ok: false, error: authErrorMessage(codeOf(error), fallback) };
}

export async function signIn({
  email,
  password,
  headers,
  now = Date.now(),
  store = rateLimitStore(),
}: {
  email: string;
  password: string;
  headers: Headers;
  now?: number;
  store?: RateLimitStore;
}): Promise<SignedInResult> {
  const limited = await spend(
    [
      { rule: SIGN_IN_ADDRESS, key: `email:${normalizedEmail(email)}` },
      { rule: SIGN_IN_IP, key: `ip:${clientIp(headers)}` },
    ],
    now,
    store,
  );
  if (limited !== null) return limited;

  try {
    const signedIn = await auth.api.signInEmail({
      body: { email: normalizedEmail(email), password },
      headers,
    });

    return { ok: true, userId: signedIn.user.id };
  } catch (error) {
    return refusal(error, "Could not sign you in. Try again.");
  }
}

export async function signUp({
  name,
  email,
  password,
  headers,
  now = Date.now(),
  store = rateLimitStore(),
}: {
  name: string;
  email: string;
  password: string;
  headers: Headers;
  now?: number;
  store?: RateLimitStore;
}): Promise<AuthResult> {
  const limited = await spend(
    [
      { rule: SIGN_UP_ADDRESS, key: `email:${normalizedEmail(email)}` },
      { rule: SIGN_UP_IP, key: `ip:${clientIp(headers)}` },
    ],
    now,
    store,
  );
  if (limited !== null) return limited;

  try {
    await auth.api.signUpEmail({
      body: { name: name.trim(), email: normalizedEmail(email), password },
      headers,
    });
  } catch (error) {
    return refusal(error, "Could not create your account. Try again.");
  }

  return { ok: true };
}

export async function requestPasswordReset({
  email,
  headers,
  now = Date.now(),
  store = rateLimitStore(),
}: {
  email: string;
  headers: Headers;
  now?: number;
  store?: RateLimitStore;
}): Promise<AuthResult> {
  const limited = await spend(
    [
      { rule: RESET_ADDRESS, key: `email:${normalizedEmail(email)}` },
      { rule: RESET_IP, key: `ip:${clientIp(headers)}` },
    ],
    now,
    store,
  );
  if (limited !== null) return limited;

  try {
    await auth.api.requestPasswordReset({
      body: { email: normalizedEmail(email), redirectTo: `${appOrigin()}/reset-password` },
      headers,
    });
  } catch (error) {
    return refusal(error, "Could not send the reset link. Try again.");
  }

  return { ok: true };
}

export async function resetPassword({
  token,
  password,
  now = Date.now(),
  store = rateLimitStore(),
}: {
  token: string;
  password: string;
  now?: number;
  store?: RateLimitStore;
}): Promise<AuthResult> {
  const limited = await spend([{ rule: RESET_TOKEN, key: `reset:${token}` }], now, store);
  if (limited !== null) return limited;

  try {
    await auth.api.resetPassword({ body: { newPassword: password, token } });
  } catch (error) {
    return refusal(error, "Could not reset your password. Try again.");
  }

  return { ok: true };
}

export async function signOut({ headers }: { headers: Headers }): Promise<void> {
  await auth.api.signOut({ headers });
}
