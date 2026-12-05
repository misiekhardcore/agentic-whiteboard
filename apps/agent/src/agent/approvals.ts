/**
 * What the model reads when a person declines: the middleware answers the parked
 * call with this text, naming it by the interrupt's own description.
 */
export function declineMessage(input: {
  /** The interrupt's description: the card's title, target and consequence. */
  description: string;
  decision: "reject" | "revise";
  note: string | null;
}): string {
  const { description, decision, note } = input;

  if (decision === "reject") {
    const theirNote = note === null ? "" : ` Their note: ${note}`;
    return `The person did not approve: ${description} Nothing was changed.${theirNote}`;
  }

  return `The person asked you to revise this change: ${description} Their note: ${note ?? ""}. Nothing was changed. Propose a different change.`;
}
