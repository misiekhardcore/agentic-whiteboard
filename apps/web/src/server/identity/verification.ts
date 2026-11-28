import { appOrigin, auth } from "./auth";
import { authErrorMessage } from "./authErrorMessage";
import { clientIp } from "./clientIp";
import { createSlidingWindowLimiter } from "./rateLimit";

export type VerificationResult = { ok: true } | { ok: false; error: string };

const TEN_MINUTES = 10 * 60 * 1_000;

/**
 * A verification email can be resent at most once per ten minutes per address,
 * with the IP budget from the rest of identity alongside it. Without the
 * address window, a button on a page would be a mail amplifier.
 */
const resendByAddress = createSlidingWindowLimiter({ limit: 1, windowMs: TEN_MINUTES });
const resendByIp = createSlidingWindowLimiter({ limit: 5, windowMs: TEN_MINUTES });

export async function resendVerification({
  email,
  headers,
  now = Date.now(),
}: {
  email: string;
  headers: Headers;
  now?: number;
}): Promise<VerificationResult> {
  const keys = [
    { limiter: resendByAddress, key: `email:${email.trim().toLowerCase()}` },
    { limiter: resendByIp, key: `ip:${clientIp(headers)}` },
  ];

  for (const attempt of keys) {
    const check = attempt.limiter.check(attempt.key, now);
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
