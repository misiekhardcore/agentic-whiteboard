import { isNonEmptyString, isRecord } from "./guards";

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
  userId: string;
  memberId: string;
};

export type Actor = UserActor | AgentActor;

export function actorReference(actor: Actor): string {
  return actor.type === "user" ? `user:${actor.userId}` : `agent:${actor.runId}`;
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
      isNonEmptyString(value.userId) &&
      isNonEmptyString(value.memberId)
    );
  }
  return false;
}
