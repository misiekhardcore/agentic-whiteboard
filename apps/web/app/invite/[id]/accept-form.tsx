"use client";

import { Button } from "@konopskidev/ui/components/button";
import { toast } from "@konopskidev/ui/components/sonner";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { useRouter } from "next/navigation";
import { useActionState, useCallback } from "react";

import { acceptInvitationAction } from "./actions";
import { EMPTY_ACCEPT_INVITATION_FORM_STATE, type AcceptInvitationFormState } from "./formState";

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
  const submit = useCallback(
    async (previous: AcceptInvitationFormState, formData: FormData) => {
      const next = await acceptInvitationAction(previous, formData);
      if (next.error === null) {
        toast.success(`You joined ${organizationName}.`, {
          id: `invite-accept:${invitationId}`,
        });
        router.push(routes.home);
      }
      return next;
    },
    [invitationId, organizationName, router],
  );
  const [state, formAction, pending] = useActionState(submit, EMPTY_ACCEPT_INVITATION_FORM_STATE);

  return (
    <form action={formAction} className="stack">
      <input type="hidden" name="invitationId" value={invitationId} />
      <ErrorText>{state.error}</ErrorText>
      <Button type="submit" disabled={pending} className="w-full">
        {!!pending && <Spinner />}
        {pending ? "Joining…" : "Accept invitation"}
      </Button>
    </form>
  );
}
