"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@konopskidev/ui/components/avatar";
import { Button } from "@konopskidev/ui/components/button";
import { Input } from "@konopskidev/ui/components/input";
import type { CommentRecord } from "@v2/capabilities";
import { Check, Pencil, Trash2 } from "lucide-react";
import { useActionState } from "react";

import { textField } from "./formData";

import { IconButton } from "@/src/ui/IconButton";
import { initialsOf } from "@/src/ui/initials";

type EditState = { error: string | null; done: number };

export function CommentItem({
  comment,
  author,
  editing,
  onBeginEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
}: {
  comment: CommentRecord;
  author: { name: string; image: string | null };
  editing: boolean;
  onBeginEdit: (comment: CommentRecord) => void;
  onCancelEdit: () => void;
  onSaveEdit: (commentId: string, body: string) => Promise<boolean>;
  onDelete: (commentId: string) => void;
}) {
  const [editState, editAction, editPending] = useActionState(
    async (previous: EditState, formData: FormData): Promise<EditState> => {
      const body = textField(formData, "body");
      const saved = await onSaveEdit(comment.id, body);
      return saved ? { error: null, done: previous.done + 1 } : previous;
    },
    { error: null, done: 0 },
  );

  return (
    <div
      className="flex gap-2 pl-2 border-l border-border space-y-1"
      data-testid="comment"
      data-comment-id={comment.id}
    >
      <Avatar className="size-6 shrink-0">
        {author.image !== null && <AvatarImage src={author.image} alt="" />}
        <AvatarFallback>{initialsOf(author.name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1 space-y-1">
        {editing ? (
          <form action={editAction} className="flex gap-2">
            <Input
              key={editState.done}
              name="body"
              aria-label="Edit comment"
              className="flex-1 rounded border border-border px-2 py-1 text-sm"
              defaultValue={comment.body}
              disabled={editPending}
            />
            <IconButton
              type="submit"
              variant="ghost"
              size="icon-sm"
              className="h-6 w-6"
              label="Save"
              disabled={editPending}
            >
              <Check className="size-3.5" />
            </IconButton>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs"
              onClick={onCancelEdit}
            >
              Cancel
            </Button>
          </form>
        ) : (
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm">{comment.body}</p>
            <div className="flex gap-1">
              <IconButton
                type="button"
                variant="ghost"
                size="icon-sm"
                className="h-6 w-6 text-muted-foreground"
                label="Edit"
                onClick={() => onBeginEdit(comment)}
              >
                <Pencil className="size-3.5" />
              </IconButton>
              <IconButton
                type="button"
                variant="ghost"
                size="icon-sm"
                className="h-6 w-6 text-destructive"
                label="Delete comment"
                onClick={() => onDelete(comment.id)}
              >
                <Trash2 className="size-3.5" />
              </IconButton>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
