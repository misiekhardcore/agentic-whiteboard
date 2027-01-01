import type { RateLimitStore } from "@v2/db";

import { appOrigin, auth } from "./auth";
import { authErrorMessage } from "./authErrorMessage";
import { clientIp } from "./clientIp";
import { createSlidingWindowLimiter } from "./rateLimit";
import type { WindowRule } from "./rateLimit";
import { rateLimitStore } from "./rateLimitStore";

export type VerificationResult = { ok: true } | { ok: false; error: string };

const TEN_MINUTES = 10 * 60 * 1_000;

const RESEND_ADDRESS: WindowRule = {
  action: "resend-verification-address",
  limit: 1,
  windowMs: TEN_MINUTES,
};
const RESEND_IP: WindowRule = {
  action: "resend-verification-ip",
  limit: 5,
  windowMs: TEN_MINUTES,
};

export async function resendVerification({
  email,
  headers,
  now = Date.now(),
  store = rateLimitStore(),
}: {
  email: string;
  headers: Headers;
  now?: number;
  store?: RateLimitStore;
}): Promise<VerificationResult> {
  const attempts = [
    { rule: RESEND_ADDRESS, key: `email:${email.trim().toLowerCase()}` },
    { rule: RESEND_IP, key: `ip:${clientIp(headers)}` },
  ];

  for (const attempt of attempts) {
    const check = await createSlidingWindowLimiter(attempt.rule, store).check(attempt.key, now);
    if (!check.allowed) {
      const wait =
        check.retryAfterSeconds >= 60
          ? `${Math.ceil(check.retryAfterSeconds / 60)} minute(s)`
          : `${check.retryAfterSeconds} second(s)`;
      return { ok: false, error: `Too many attempts. Try again in ${wait}.` };
    }
  }

  try {
    await auth.api.sendVerificationEmail({
      body: { email: email.trim().toLowerCase(), callbackURL: `${appOrigin()}/` },
      headers,
    });
  } catch (error) {
    console.error(
      "[identity] verification resend failed:",
      error instanceof Error ? error.message : error,
    );
    return { ok: false, error: authErrorMessage(undefined, "Could not send the link. Try again.") };
  }

  return { ok: true };
}
