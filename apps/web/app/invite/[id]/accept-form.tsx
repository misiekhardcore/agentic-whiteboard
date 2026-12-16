"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { useActionState } from "react";

import { acceptInvitationAction } from "./actions";
import { EMPTY_ACCEPT_INVITATION_FORM_STATE } from "./formState";

export function AcceptInvitationForm({ invitationId }: { invitationId: string }) {
  const [state, formAction, pending] = useActionState(
    acceptInvitationAction,
    EMPTY_ACCEPT_INVITATION_FORM_STATE,
  );

  return (
    <form action={formAction} className="stack">
      <input type="hidden" name="invitationId" value={invitationId} />
      {state.error !== null && (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" disabled={pending} className="w-full">
        {!!pending && <Spinner />}
        {pending ? "Joining…" : "Accept invitation"}
      </Button>
    </form>
  );
}
