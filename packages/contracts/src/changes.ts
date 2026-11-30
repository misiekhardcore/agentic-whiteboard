import type { Actor } from "./actor";

/**
 * One dataset a successful call changed. The browser re-reads through its own
 * authorization; a change is a hint, never a row.
 */
export type Change = {
  key: string;
  scope: "person" | "account";
};

/** One topic's worth of changes: the keys a channel receives and re-reads. */
export type ChangeBatch = {
  topic: string;
  keys: string[];
};

/**
 * The datasets a surface can re-read. A capability names one of these rather
 * than a route, so a publisher does not have to know which page happened to
 * render the change.
 */
export const CHANGE_KEYS = {
  workspaces: "workspaces",
  organization: "organization",
  /** One workspace's own surface, for a page that shows a single one. */
  workspace: (id: string): string => `workspace:${id}`,
} as const;

/** Realtime's two private topics. The browser is told them; it never chooses. */
export const PERSON_TOPIC_PREFIX = "app:user:";
export const ACCOUNT_TOPIC_PREFIX = "app:org:";

/** The person a change belongs to, whoever acts: a user acts as themselves. */
function personIdOf(actor: Actor): string {
  return actor.type === "user" ? actor.userId : actor.requestedByUserId;
}

/**
 * The one topic a change goes to. A person change always goes to the person; an
 * account change goes to the organization when one is active and to the person
 * otherwise, because a personal account's id is the person's.
 */
export function topicForChange(change: Change, actor: Actor): string {
  const personTopic = `${PERSON_TOPIC_PREFIX}${personIdOf(actor)}`;
  if (change.scope === "person") return personTopic;

  return actor.accountId === personIdOf(actor)
    ? personTopic
    : `${ACCOUNT_TOPIC_PREFIX}${actor.accountId}`;
}

/**
 * Groups the changes a call declared into one batch per topic, in declaration
 * order, with keys deduplicated. The browser publishes and joins from this
 * shape, so the topic is derived from the actor here rather than by a caller.
 */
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
