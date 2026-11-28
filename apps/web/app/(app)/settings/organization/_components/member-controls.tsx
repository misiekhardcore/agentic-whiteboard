"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import { useActionState } from "react";

import { changeMemberRoleAction, removeMemberAction } from "../actions";

import { EMPTY_AUTH_FORM_STATE } from "@/src/server/identity/formState";

/**
 * The role and removal controls sit on forms, so a refused change answers a
 * sentence instead of silently doing nothing. The capability refuses the same
 * request when it is sent without the interface.
 */
export function ChangeRoleForm({ memberId, role }: { memberId: string; role: "admin" | "member" }) {
  const [state, formAction, pending] = useActionState(
    changeMemberRoleAction,
    EMPTY_AUTH_FORM_STATE,
  );

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="memberId" value={memberId} />
      <select
        name="role"
        defaultValue={role}
        aria-label="Member role"
        className="border-input bg-background h-8 rounded-md border px-2 text-sm"
      >
        <option value="member">Member</option>
        <option value="admin">Admin</option>
      </select>
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      {state.error ? (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      ) : null}
      {state.notice ? (
        <Alert>
          <AlertDescription>{state.notice}</AlertDescription>
        </Alert>
      ) : null}
    </form>
  );
}

export function RemoveMemberForm({ memberId }: { memberId: string }) {
  const [state, formAction, pending] = useActionState(removeMemberAction, EMPTY_AUTH_FORM_STATE);

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="memberId" value={memberId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Removing…" : "Remove"}
      </Button>
      {state.error ? (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      ) : null}
      {state.notice ? (
        <Alert>
          <AlertDescription>{state.notice}</AlertDescription>
        </Alert>
      ) : null}
    </form>
  );
}
