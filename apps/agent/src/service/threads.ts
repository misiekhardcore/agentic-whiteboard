import { Overwrite } from "@langchain/langgraph";
import { threadTitleFromMessage } from "@v2/contracts";
import type { AgentRunStatus, AgentThread } from "@v2/contracts";

import {
  createAgentGraph,
  pendingApprovals,
  readCheckpoint,
  readThreadState,
} from "../agent/graph";
import {
  branchPrefix,
  lastHumanText,
  messageTarget,
  toUiMessages,
  withPendingApprovals,
} from "../agent/messages";

import { pendingView } from "./approvals";
import type { AgentService } from "./context";
import { graphForThread, threadMessages } from "./runs";

export type ForkInput = {
  sourceThreadId: string;
  messageId: string;
};

export type ForkResult =
  | { kind: "self" }
  | { kind: "no-checkpointer" }
  | { kind: "missing" }
  | { kind: "unfinished" }
  | { kind: "branched"; title: string };

export type RewindResult =
  | { kind: "no-checkpointer" }
  | { kind: "busy" }
  | { kind: "missing" }
  | { kind: "not-prompt" }
  | { kind: "copied" }
  | { kind: "rewound" };

export type DeleteThreadResult =
  | { kind: "no-store" }
  | { kind: "missing" }
  | { kind: "failed" }
  | { kind: "deleted"; threadId: string };

export async function forkThread(
  service: AgentService,
  newThreadId: string,
  input: ForkInput,
): Promise<ForkResult> {
  if (input.sourceThreadId === newThreadId) return { kind: "self" };

  const deps = service.dependencies();
  if (deps.checkpointer === null) return { kind: "no-checkpointer" };

  const source = await readThreadState(graphForThread(deps, input.sourceThreadId));
  const messages = source.messages;
  const target = messageTarget(messages, input.messageId);
  const prefix = branchPrefix(messages, input.messageId);

  if (target === null || prefix === null) return { kind: "missing" };

  const prompt = [...messages.slice(0, target.index + 1)].reverse().find((message) => {
    return message.getType() === "human";
  });
  const promptId = prompt?.id;
  const run =
    promptId === undefined
      ? undefined
      : (await deps.store.runsIn(input.sourceThreadId)).find((one) => one.messageId === promptId);

  if (run !== undefined && (run.status === "running" || run.status === "awaiting_approval")) {
    return { kind: "unfinished" };
  }

  const destination = graphForThread(deps, newThreadId);
  await createAgentGraph(destination).updateState(
    { configurable: { thread_id: newThreadId } },
    {
      messages: new Overwrite(prefix),
      outcome: null,
      plan: prefix.length === messages.length ? source.plan : null,
    },
  );

  return { kind: "branched", title: threadTitleFromMessage(lastHumanText(prefix)) };
}

export async function rewindThread(
  service: AgentService,
  threadId: string,
  messageId: string,
): Promise<RewindResult> {
  const deps = service.dependencies();
  if (deps.checkpointer === null) return { kind: "no-checkpointer" };

  const latest = await deps.store.latestRun(threadId);
  if (latest !== null && (latest.status === "running" || latest.status === "awaiting_approval")) {
    return { kind: "busy" };
  }

  const messages = await threadMessages(deps, threadId);
  const target = messageTarget(messages, messageId);

  if (target === null) return { kind: "missing" };
  if (target.role !== "user") return { kind: "not-prompt" };
  if (target.copied) return { kind: "copied" };

  const kept = messages.slice(0, target.index);
  const graph = createAgentGraph(graphForThread(deps, threadId));

  await graph.updateState(
    { configurable: { thread_id: threadId } },
    {
      messages: new Overwrite(kept),
      outcome: null,
      plan: null,
    },
  );

  return { kind: "rewound" };
}

export async function readThread(
  service: AgentService,
  conversationId: string,
): Promise<AgentThread> {
  const deps = service.dependencies();
  const run = await deps.store.latestRun(conversationId);
  const status: AgentRunStatus = run?.status ?? "idle";

  let messages: AgentThread["messages"] = [];

  if (deps.checkpointer !== null) {
    const graph = graphForThread(deps, conversationId);
    messages = toUiMessages(await readCheckpoint(graph));

    if (run !== null && run.status === "awaiting_approval") {
      const parked = await pendingApprovals(graph);
      const pending = await Promise.all(parked.map((call) => pendingView(deps, run, call)));
      messages = withPendingApprovals(messages, pending);
    }
  }

  return {
    runId: run?.id ?? null,
    messages,
    status,
    abortReason: run?.abortReason ?? null,
  };
}

export async function deleteThread(
  service: AgentService,
  threadId: string,
): Promise<DeleteThreadResult> {
  const deps = service.dependencies();

  if (deps.threads === null) return { kind: "no-store" };

  const thread = await deps.threads.findById(threadId);
  if (thread === null) return { kind: "missing" };

  try {
    await deps.checkpointer?.deleteThread(thread.id);
    await deps.threads.remove(thread.id);
  } catch {
    return { kind: "failed" };
  }

  return { kind: "deleted", threadId: thread.id };
}
