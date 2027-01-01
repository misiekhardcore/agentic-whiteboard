"use client";

import { Button } from "@konopskidev/ui/components/button";
import { toast } from "@konopskidev/ui/components/sonner";

import { changeMemberRoleAction, removeMemberAction } from "../actions";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";
import { useFormAction } from "@/src/ui/forms/useFormAction";

export function ChangeRoleForm({
  memberId,
  email,
  role,
}: {
  memberId: string;
  email: string;
  role: "admin" | "member";
}) {
  const [state, formAction, pending] = useFormAction(
    changeMemberRoleAction,
    initialFormState({ memberId, role }),
    (_result, formData) => {
      const value = formData.get("role");
      const nextRole = typeof value === "string" ? value : "";
      toast.success(`Changed ${email} to ${nextRole}.`, {
        id: `member-role:${memberId}`,
      });
    },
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
      <ErrorText>{state.error}</ErrorText>
    </form>
  );
}

export function RemoveMemberForm({ memberId, email }: { memberId: string; email: string }) {
  const [state, formAction, pending] = useFormAction(
    removeMemberAction,
    initialFormState({ memberId }),
    () => {
      toast.success(`Removed ${email}.`, { id: `member-remove:${memberId}` });
    },
  );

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
