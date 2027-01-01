"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import type { AcceptInvitationFormState } from "./formState";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { acceptInvitation } from "@/src/server/identity/invitations";
import { failedFormState, initialFormState } from "@/src/ui/forms/formState";

export async function acceptInvitationAction(
  _previous: AcceptInvitationFormState,
  formData: FormData,
): Promise<AcceptInvitationFormState> {
  const invitationId = formData.get("invitationId");
  if (typeof invitationId !== "string" || invitationId.length === 0) {
    return failedFormState({ invitationId: "" }, "That invitation link is incomplete.");
  }

  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.invite(invitationId)));

  const result = await acceptInvitation({
    invitationId,
    session,
    headers: await headers(),
  });

  if (!result.ok) return failedFormState({ invitationId }, result.error);

  return initialFormState({ invitationId });
}
