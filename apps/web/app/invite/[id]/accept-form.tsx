"use client";

import { Button } from "@konopskidev/ui/components/button";
import { toast } from "@konopskidev/ui/components/sonner";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";

import { acceptInvitationAction } from "./actions";
import { EMPTY_ACCEPT_INVITATION_FORM_STATE } from "./formState";

import { routes } from "@/src/routes";
import { ErrorText } from "@/src/ui/errors/ErrorText";

export function AcceptInvitationForm({
  invitationId,
  organizationName,
}: {
  invitationId: string;
  organizationName: string;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    acceptInvitationAction,
    EMPTY_ACCEPT_INVITATION_FORM_STATE,
  );

  useEffect(() => {
    if (state === EMPTY_ACCEPT_INVITATION_FORM_STATE || state.error !== null) return;

    toast.success(`You joined ${organizationName}.`, {
      id: `invite-accept:${invitationId}`,
    });
    router.push(routes.home);
  }, [state, organizationName, invitationId, router]);

  return (
    <form action={formAction} className="stack">
      <input type="hidden" name="invitationId" value={invitationId} />
      {state.error !== null && <ErrorText>{state.error}</ErrorText>}
      <Button type="submit" disabled={pending} className="w-full">
        {!!pending && <Spinner />}
        {pending ? "Joining…" : "Accept invitation"}
      </Button>
    </form>
  );
}
