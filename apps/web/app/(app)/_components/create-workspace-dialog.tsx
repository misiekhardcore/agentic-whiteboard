"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import type { ButtonProps } from "@konopskidev/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@konopskidev/ui/components/dialog";
import { Input } from "@konopskidev/ui/components/input";
import { Label } from "@konopskidev/ui/components/label";
import { Textarea } from "@konopskidev/ui/components/textarea";
import { WORKSPACE_DESCRIPTION_MAX, WORKSPACE_NAME_MAX } from "@v2/capabilities";
import { useActionState, useState } from "react";

import { createWorkspaceAction } from "../workspaces/actions";

const EMPTY_STATE: { error: string | null } = { error: null };

export function CreateWorkspaceDialog({ children = "New workspace", ...buttonProps }: ButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button {...buttonProps}>{children}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create a new workspace</DialogTitle>
        </DialogHeader>
        {open ? <CreateWorkspaceForm /> : null}
      </DialogContent>
    </Dialog>
  );
}

function CreateWorkspaceForm() {
  const [state, formAction, pending] = useActionState(createWorkspaceAction, EMPTY_STATE);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="new-workspace-name">Workspace name</Label>
        <Input
          id="new-workspace-name"
          name="name"
          maxLength={WORKSPACE_NAME_MAX}
          placeholder="Activation plan"
          required
          autoFocus
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="new-workspace-description">
          Description <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea
          id="new-workspace-description"
          name="description"
          rows={3}
          maxLength={WORKSPACE_DESCRIPTION_MAX}
          placeholder="What is this workspace for?"
        />
      </div>

      {state.error === null ? null : (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create workspace"}
        </Button>
      </DialogFooter>
    </form>
  );
}
