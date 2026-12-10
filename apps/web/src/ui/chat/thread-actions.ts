import type { ChatThreadSummary } from "@v2/contracts";

export type ThreadActionId = "history" | "rename" | "archive" | "delete";

export type ThreadActionConfirmation = {
  title: string;
  description: string;
  confirmLabel: string;
  pendingLabel: string;
};

export type ThreadAction = {
  id: ThreadActionId;
  label: string;
  destructive: boolean;
  confirmation: ThreadActionConfirmation | null;
};

export function threadActions(thread: ChatThreadSummary | null): ThreadAction[] {
  const history: ThreadAction = {
    id: "history",
    label: "History",
    destructive: false,
    confirmation: null,
  };

  if (thread === null) return [history];

  return [
    history,
    { id: "rename", label: "Rename", destructive: false, confirmation: null },
    {
      id: "archive",
      label: "Archive",
      destructive: true,
      confirmation: {
        title: `Archive “${thread.title}”?`,
        description: "It leaves your list until you restore it. Nothing is deleted.",
        confirmLabel: "Archive",
        pendingLabel: "Archiving…",
      },
    },
    {
      id: "delete",
      label: "Delete",
      destructive: true,
      confirmation: {
        title: `Delete “${thread.title}”?`,
        description: "This removes its transcript too. This cannot be undone.",
        confirmLabel: "Delete",
        pendingLabel: "Deleting…",
      },
    },
  ];
}
