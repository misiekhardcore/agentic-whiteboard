import type { InvitationForDecision } from "./types";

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
