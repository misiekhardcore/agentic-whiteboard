"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { DragEndEvent } from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@konopskidev/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@konopskidev/ui/components/dropdown-menu";
import { Input } from "@konopskidev/ui/components/input";
import { GripVertical } from "lucide-react";
import { useState } from "react";

import { queueDraftHasText, queueOrderAfterMove, visibleQueueItems } from "./chat-queue";

import type { ChatQueueItem } from "@/src/ui/agent/chat-client";

function SortableQueueRow({
  item,
  editing,
  editText,
  onEditText,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onRemove,
  onSendNow,
}: {
  item: ChatQueueItem;
  editing: boolean;
  editText: string;
  onEditText: (text: string) => void;
  onStartEdit: () => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onRemove: () => void;
  onSendNow: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: editing,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex items-start gap-2 rounded-2xl border border-dashed px-3 py-2 text-sm ${
        isDragging ? "touch-none opacity-40" : ""
      }`}
      data-testid="queued-prompt"
    >
      <button
        type="button"
        aria-label="Reorder queued prompt"
        className="mt-0.5 cursor-grab text-muted-foreground"
        {...attributes}
        {...listeners}
      >
        <GripVertical aria-hidden className="size-4" />
      </button>

      {!!editing && (
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Input
            value={editText}
            onChange={(event) => onEditText(event.target.value)}
            aria-label="Queued prompt text"
            className="h-8"
            autoFocus
          />
          <Button
            type="button"
            size="xs"
            disabled={!queueDraftHasText(editText)}
            onClick={onSaveEdit}
          >
            Save
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={onCancelEdit}>
            Cancel
          </Button>
        </div>
      )}
      {!editing && (
        <>
          <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{item.text}</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Queued prompt actions"
              >
                ⋯
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={onStartEdit}>Edit</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={onRemove}>
                Remove
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onSendNow}>Send now</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
    </li>
  );
}

export function QueuedPromptList({
  items,
  paused,
  expanded,
  onToggleExpanded,
  onResume,
  onReorder,
  onEdit,
  onRemove,
  onSendNow,
}: {
  items: readonly ChatQueueItem[];
  paused: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onResume: () => void;
  onReorder: (ids: string[]) => void;
  onEdit: (itemId: string, text: string) => void;
  onRemove: (itemId: string) => void;
  onSendNow: (itemId: string) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (items.length === 0) return null;

  const visible = visibleQueueItems(items, expanded);
  const listClassName = !!expanded && items.length > 5 ? "max-h-60 overflow-y-auto" : undefined;

  function handleDragEnd(event: DragEndEvent): void {
    const { active, over } = event;
    if (over === null) return;

    const next = queueOrderAfterMove(items, String(active.id), String(over.id));
    if (next.some((id, index) => id !== items[index]?.id)) onReorder(next);
  }

  return (
    <section
      aria-label="Prompt queue"
      data-testid="queued-prompts"
      className="stack-tight rounded-lg border border-border px-3 py-2"
    >
      <header className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground" data-testid="queue-count">
          Queued prompts · {items.length}
        </p>
        <div className="flex items-center gap-1">
          {!!paused && (
            <Button type="button" size="xs" onClick={onResume}>
              Resume
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-expanded={expanded}
            onClick={onToggleExpanded}
          >
            {expanded ? "Collapse" : "Expand"}
          </Button>
        </div>
      </header>

      <div className={listClassName}>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext
            items={visible.map((item) => item.id)}
            strategy={verticalListSortingStrategy}
          >
            <ul aria-label="Queued prompts" className="flex flex-col gap-2">
              {visible.map((item) => (
                <SortableQueueRow
                  key={item.id}
                  item={item}
                  editing={editingId === item.id}
                  editText={editText}
                  onEditText={setEditText}
                  onStartEdit={() => {
                    setEditingId(item.id);
                    setEditText(item.text);
                  }}
                  onSaveEdit={() => {
                    const text = editText.trim();
                    if (text.length === 0) return;
                    onEdit(item.id, text);
                    setEditingId(null);
                    setEditText("");
                  }}
                  onCancelEdit={() => {
                    setEditingId(null);
                    setEditText("");
                  }}
                  onRemove={() => onRemove(item.id)}
                  onSendNow={() => onSendNow(item.id)}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      </div>
    </section>
  );
}
