"use client";

import { Button } from "@konopskidev/ui/components/button";
import { toast } from "@konopskidev/ui/components/sonner";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { useRouter } from "next/navigation";

import { acceptInvitationAction } from "./actions";

import { routes } from "@/src/routes";
import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";
import { useFormAction } from "@/src/ui/forms/useFormAction";

export function AcceptInvitationForm({
  invitationId,
  organizationName,
}: {
  invitationId: string;
  organizationName: string;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useFormAction(
    acceptInvitationAction,
    initialFormState({ invitationId: "" }),
    () => {
      toast.success(`You joined ${organizationName}.`, {
        id: `invite-accept:${invitationId}`,
      });
      router.push(routes.home);
    },
  );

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
