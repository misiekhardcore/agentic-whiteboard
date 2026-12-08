export type UserActor = {
  type: "user";
  userId: string;
  accountId: string;
};

export type AgentActor = {
  type: "agent";
  runId: string;
  accountId: string;
  requestedByUserId: string;
};

export type Actor = UserActor | AgentActor;

export type Caller = "human" | "agent";

export function callerOf(actor: Actor): Caller {
  return actor.type === "user" ? "human" : "agent";
}

export function actorReference(actor: Actor): string {
  return actor.type === "user" ? `user:${actor.userId}` : `agent:${actor.runId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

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
