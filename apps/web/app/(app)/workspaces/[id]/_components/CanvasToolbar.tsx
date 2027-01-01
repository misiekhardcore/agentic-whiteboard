"use client";

import { MessageCirclePlus } from "lucide-react";
import {
  DefaultToolbar,
  DefaultToolbarContent,
  TldrawUiButtonIcon,
  TldrawUiToolbarButton,
} from "tldraw";

export function CanvasToolbar({
  commentsMode,
  readOnly,
  onToggleComments,
  onAddComment,
}: {
  commentsMode: boolean;
  readOnly: boolean;
  onToggleComments: () => void;
  onAddComment: () => void;
}) {
  return (
    <DefaultToolbar maxItems={10}>
      <TldrawUiToolbarButton
        type="tool"
        title="Comments"
        tooltip="Comments"
        aria-label="Comments"
        aria-pressed={commentsMode}
        isActive={commentsMode}
        disabled={readOnly}
        data-testid="canvas-comments-mode-toggle"
        onClick={onToggleComments}
      >
        <TldrawUiButtonIcon icon="comment" />
      </TldrawUiToolbarButton>
      {!readOnly && (
        <TldrawUiToolbarButton
          type="tool"
          title="Comment"
          tooltip="Comment"
          aria-label="Comment"
          data-testid="canvas-add-comment"
          onClick={onAddComment}
        >
          <MessageCirclePlus className="size-[18px]" aria-hidden="true" />
        </TldrawUiToolbarButton>
      )}
      <DefaultToolbarContent />
    </DefaultToolbar>
  );
}
