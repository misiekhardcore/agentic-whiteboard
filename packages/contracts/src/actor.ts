/**
 * A person acting with their own session. The account is the tenancy scope the
 * request acts in; it is read server-side and never supplied by a caller.
 */
export type UserActor = {
  type: "user";
  userId: string;
  accountId: string;
};

/**
 * The agent acting as its own participant, always on behalf of the person who
 * requested the run. The run's credential narrows what it may do; it never
 * widens it.
 */
export type AgentActor = {
  type: "agent";
  runId: string;
  accountId: string;
  requestedByUserId: string;
};

export type Actor = UserActor | AgentActor;

/** How a capability names the callers it exposes itself to. */
export type Caller = "human" | "agent";

export function callerOf(actor: Actor): Caller {
  return actor.type === "user" ? "human" : "agent";
}

/** How every room owner records who wrote a piece of content. */
export function actorReference(actor: Actor): string {
  return actor.type === "user" ? `user:${actor.userId}` : `agent:${actor.runId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * The service authenticates its caller, so an actor that arrives on a request
 * body is still checked here: the two actor shapes are the only ones that
 * exist, and a caller cannot invent a third.
 */
export function isActor(value: unknown): value is Actor {
  if (!isRecord(value)) return false;
  if (value.type === "user") {
    return (
      isNonEmptyString(value.userId) &&
      isNonEmptyString(value.accountId) &&
      value.runId === undefined
    );
  }
  if (value.type === "agent") {
    return (
      isNonEmptyString(value.runId) &&
      isNonEmptyString(value.accountId) &&
      isNonEmptyString(value.requestedByUserId)
    );
  }
  return false;
}
