"use client";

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
import { toast } from "@konopskidev/ui/components/sonner";
import { Textarea } from "@konopskidev/ui/components/textarea";
import { WORKSPACE_DESCRIPTION_MAX, WORKSPACE_NAME_MAX } from "@v2/capabilities";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { createWorkspaceAction } from "../workspaces/actions";
import type { CreateWorkspaceFormState } from "../workspaces/actions";

import { routes } from "@/src/routes";
import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";
import { useFormAction } from "@/src/ui/forms/useFormAction";

const EMPTY_STATE: CreateWorkspaceFormState = initialFormState({
  name: "",
  description: "",
  workspaceId: null,
});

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
        {!!open && <CreateWorkspaceForm onCreated={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function CreateWorkspaceForm({ onCreated }: { onCreated: () => void }) {
  const router = useRouter();
  const [state, formAction, pending] = useFormAction(
    createWorkspaceAction,
    EMPTY_STATE,
    (result) => {
      const { name, workspaceId } = result.values;
      if (workspaceId === null) return;
      toast.success(`Created workspace “${name}”.`, { id: `workspace-create:${workspaceId}` });
      onCreated();
      router.push(routes.workspace(workspaceId));
    },
  );

  return (
    <form action={formAction} className="stack">
      <div className="stack-tight">
        <Label htmlFor="new-workspace-name">Workspace name</Label>
        <Input
          id="new-workspace-name"
          name="name"
          maxLength={WORKSPACE_NAME_MAX}
          placeholder="Activation plan"
          defaultValue={state.values.name}
          required
          autoFocus
        />
      </div>

      <div className="stack-tight">
        <Label htmlFor="new-workspace-description">
          Description <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea
          id="new-workspace-description"
          name="description"
          rows={3}
          maxLength={WORKSPACE_DESCRIPTION_MAX}
          placeholder="What is this workspace for?"
          defaultValue={state.values.description}
        />
      </div>

      <ErrorText>{state.error}</ErrorText>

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
