"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Textarea } from "@konopskidev/ui/components/textarea";
import { MessageSquarePlus } from "lucide-react";
import type { CSSProperties } from "react";

import { IconButton } from "@/src/ui/IconButton";

export function CommentComposer({
  quote,
  value,
  onChange,
  onSubmit,
  onCancel,
  className,
  style,
}: {
  quote: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  className: string;
  style?: CSSProperties;
}) {
  return (
    <div className={className} style={style} data-testid="comment-composer">
      <p className="mb-2 text-xs text-muted-foreground">“{quote}”</p>
      <Textarea
        aria-label="Comment"
        className="w-full rounded border border-border px-2 py-1 text-sm"
        rows={3}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <div className="mt-2 flex gap-2">
        <IconButton
          type="button"
          size="icon-sm"
          label="Comment"
          disabled={value.trim().length === 0}
          onClick={onSubmit}
        >
          <MessageSquarePlus className="size-4" />
        </IconButton>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
