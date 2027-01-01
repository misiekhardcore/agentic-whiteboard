"use client";

import { Button } from "@konopskidev/ui/components/button";
import { toast } from "@konopskidev/ui/components/sonner";
import { useActionState, useCallback } from "react";

import { changeMemberRoleAction, removeMemberAction } from "../actions";
import type { ChangeMemberRoleFormState, RemoveMemberFormState } from "../formState";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";

export function ChangeRoleForm({
  memberId,
  email,
  role,
}: {
  memberId: string;
  email: string;
  role: "admin" | "member";
}) {
  const submit = useCallback(
    async (previous: ChangeMemberRoleFormState, formData: FormData) => {
      const next = await changeMemberRoleAction(previous, formData);
      if (next.error === null) {
        const value = formData.get("role");
        const nextRole = typeof value === "string" ? value : "";
        toast.success(`Changed ${email} to ${nextRole}.`, {
          id: `member-role:${memberId}`,
        });
      }
      return next;
    },
    [email, memberId],
  );
  const [state, formAction, pending] = useActionState(submit, initialFormState({ memberId, role }));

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
      <ErrorText>{state.error}</ErrorText>
    </form>
  );
}

export function RemoveMemberForm({ memberId, email }: { memberId: string; email: string }) {
  const submit = useCallback(
    async (previous: RemoveMemberFormState, formData: FormData) => {
      const next = await removeMemberAction(previous, formData);
      if (next.error === null) {
        toast.success(`Removed ${email}.`, { id: `member-remove:${memberId}` });
      }
      return next;
    },
    [email, memberId],
  );
  const [state, formAction, pending] = useActionState(submit, initialFormState({ memberId }));

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="memberId" value={memberId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Removing…" : "Remove"}
      </Button>
      <ErrorText>{state.error}</ErrorText>
    </form>
  );
}
