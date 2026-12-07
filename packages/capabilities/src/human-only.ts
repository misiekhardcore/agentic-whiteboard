/**
 * The recorded reasons a capability is human-only: the agent must not take the
 * action and cannot usefully route it, so it names the control and stops with
 * no card. A card would imply it could arrange the action.
 *
 * This is not the guidance list. Nothing here is an account-owned action the
 * agent hands back as instructions; each is a family the agent cannot stand in
 * for at all. "chat-threads" is recorded now because #128 adds the capabilities
 * that declare it; the rest are declared by the capabilities that exist today.
 */
export const HUMAN_ONLY_REASONS = {
  "chat-threads":
    "The agent answers inside a conversation, so it cannot list, rename, archive or delete the container it is running in. A steps card would imply it could arrange it.",
  "workspace-create":
    "A run is opened inside one workspace. Creating another container would let the model leave the scope the person started it in, so the person creates workspaces from the index.",
  "doc-connection":
    "Opening a document socket is the browser's handshake with the room owner. The agent reads and writes the document through the capabilities, never by holding a socket of its own.",
  "doc-save":
    "Saving now is the editor's own affordance (Ctrl+S). The agent's writes go through doc.append and doc.replace, which the room persists without asking the person to save.",
} as const;

export type HumanOnlyReason = keyof typeof HUMAN_ONLY_REASONS;

/**
 * The recorded reason for a key, or `undefined` for a key that is not on the
 * list. The registry test keeps every declaration on the list, so this stays a
 * lookup rather than a place to invent wording.
 */
export function humanOnlyReasonOf(reason: string): string | undefined {
  return Object.entries(HUMAN_ONLY_REASONS).find(([key]) => key === reason)?.[1];
}
