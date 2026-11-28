import type { InvitationForDecision } from "./types";

/**
 * Whether this person may accept this invitation now, as a sentence to show or
 * `null` for yes.
 *
 * The address decides: an invitation belongs to the person it names, not to
 * whoever holds the link. Naming the address is not enough on its own — anyone
 * can register an address they cannot read — so the address must also be
 * verified before it can claim a seat. A spent invitation is refused before the
 * expiry check so a second click says "no longer pending" rather than pretending
 * the link belonged to someone new.
 */
export function invitationRefusal(
  invitation: InvitationForDecision,
  person: { email: string; emailVerified: boolean },
  now: Date,
): string | null {
  if (invitation.status !== "pending") {
    return "This invitation is no longer pending.";
  }

  if (invitation.expiresAt.getTime() <= now.getTime()) {
    return "This invitation has expired. Ask a team admin to send a new one.";
  }

  if (invitation.email.toLowerCase() !== person.email.toLowerCase()) {
    return `This invitation is for ${invitation.email}. Sign in with the invited address to accept.`;
  }

  if (!person.emailVerified) {
    return "Verify your email address before accepting. The link is in that inbox.";
  }

  return null;
}
