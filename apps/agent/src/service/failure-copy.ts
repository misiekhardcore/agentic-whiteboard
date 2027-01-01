const FAILURE_COPY: Record<string, string> = {
  "conversation-too-long":
    "This request is more than the model can take right now: the conversation is long, or the model is close to its per-minute limit. Try again in a minute, or start a new conversation.",
  "step-budget-exhausted": "That took more steps than one turn allows. Try a narrower request.",
  "model-rate-limited": "The model is at its rate limit right now. Try again in a minute.",
  "model-unauthorized":
    "The model refused the organization's key. Save a valid key in the organization settings.",
  "model-key-unreadable":
    "The organization's stored model key cannot be read. Save the key again in the organization settings.",
  "model-base-url-missing":
    "The organization's stored model secret needs a base URL. Save the base URL in the organization settings.",
  "service-error": "The agent failed before it finished. Try again.",
};

export function failureCopy(reason: string | null | undefined): string {
  if (reason !== null && reason !== undefined && FAILURE_COPY[reason] !== undefined) {
    return FAILURE_COPY[reason];
  }

  return FAILURE_COPY["service-error"] ?? "The agent failed before it finished. Try again.";
}
