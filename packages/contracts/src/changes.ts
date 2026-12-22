import type { Actor } from "./actor";

export type Change = {
  key: string;
  scope: "person" | "organization";
};

export type ChangeBatch = {
  topic: string;
  keys: string[];
};

export type ChangeAnnouncement = {
  surface: string;
  transactionId: string;
  topic: string;
  keys: string[];
};

export const CHANGE_KEYS = {
  profile: "profile",
  workspaces: "workspaces",
  threads: "threads",
  queue: "queue",
  credits: "credits",
  organization: "organization",
  workspace: (id: string): string => `workspace:${id}`,
} as const;

export const PERSON_TOPIC_PREFIX = "app:user:";
export const ORGANIZATION_TOPIC_PREFIX = "app:org:";

function personIdOf(actor: Actor): string {
  return actor.type === "user" ? actor.userId : actor.requestedByUserId;
}

export function topicForChange(change: Change, actor: Actor): string {
  const personTopic = `${PERSON_TOPIC_PREFIX}${personIdOf(actor)}`;
  if (change.scope === "person") return personTopic;

  return actor.organizationId === personIdOf(actor)
    ? personTopic
    : `${ORGANIZATION_TOPIC_PREFIX}${actor.organizationId}`;
}

export function changesByTopic(changes: readonly Change[], actor: Actor): ChangeBatch[] {
  const batches = new Map<string, string[]>();

  for (const change of changes) {
    const topic = topicForChange(change, actor);
    const keys = batches.get(topic) ?? [];
    if (!keys.includes(change.key)) keys.push(change.key);
    batches.set(topic, keys);
  }

  return [...batches].map(([topic, keys]) => ({ topic, keys }));
}
