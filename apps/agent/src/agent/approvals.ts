/**
 * What the model reads when a person declines. The middleware answers the call
 * with this text, so the product's wording lives here instead of in a graph
 * node.
 *
 * The card is not a row any more: the middleware's own description of the
 * interrupt is the one sentence the checkpoint holds, so it is what both
 * declines name.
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
