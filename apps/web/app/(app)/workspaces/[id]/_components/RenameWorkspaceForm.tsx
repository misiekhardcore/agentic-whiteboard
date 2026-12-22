"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Input } from "@konopskidev/ui/components/input";
import { WORKSPACE_NAME_MAX } from "@v2/capabilities";
import { useActionState } from "react";

import { updateWorkspaceAction } from "../actions";

import { useSyncedState } from "@/src/ui/useSyncedState";

export function RenameWorkspaceForm({
  workspaceId,
  initialName,
  readOnly,
}: {
  workspaceId: string;
  initialName: string;
  readOnly: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    async (_previous: { name: string }, formData: FormData) => {
      await updateWorkspaceAction(workspaceId, formData);
      const submitted = formData.get("name");
      return {
        name: typeof submitted === "string" ? submitted.trim() : _previous.name,
      };
    },
    { name: initialName },
  );
  const [name, setName] = useSyncedState(initialName, state.name);

  return (
    <form action={formAction} className="flex items-center gap-2">
      <Input
        value={name}
        onChange={(event) => setName(event.target.value)}
        name="name"
        aria-label="Workspace name"
        maxLength={WORKSPACE_NAME_MAX}
        required
        disabled={readOnly || pending}
        className="h-8"
      />
      <Button type="submit" variant="outline" size="sm" disabled={readOnly || pending}>
        Rename
      </Button>
    </form>
  );
}
