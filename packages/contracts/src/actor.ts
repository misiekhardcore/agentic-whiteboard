export type UserActor = {
  type: "user";
  userId: string;
  organizationId: string;
  memberId: string;
};

export type AgentActor = {
  type: "agent";
  runId: string;
  organizationId: string;
  requestedByUserId: string;
  memberId: string;
};

export type Actor = UserActor | AgentActor;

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
      isNonEmptyString(value.organizationId) &&
      isNonEmptyString(value.memberId) &&
      value.runId === undefined
    );
  }
  if (value.type === "agent") {
    return (
      isNonEmptyString(value.runId) &&
      isNonEmptyString(value.organizationId) &&
      isNonEmptyString(value.requestedByUserId) &&
      isNonEmptyString(value.memberId)
    );
  }
  return false;
}
