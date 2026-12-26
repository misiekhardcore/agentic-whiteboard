import type { AgentThread, ChatThreadSummary } from "@v2/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

type ReducerSlot = {
  state: unknown;
  reducer: (state: unknown, action: unknown) => unknown;
  dispatch: (action: unknown) => void;
};

type RefSlot = { current: unknown };

const hooks = vi.hoisted(() => {
  let reducers: ReducerSlot[] = [];
  let refs: RefSlot[] = [];
  let cursor = 0;

  return {
    reset() {
      reducers = [];
      refs = [];
      cursor = 0;
    },
    begin() {
      cursor = 0;
    },
    reducer(create: () => ReducerSlot): ReducerSlot {
      const index = cursor;
      cursor += 1;
      const existing = reducers[index];
      if (existing !== undefined) return existing;
      const created = create();
      reducers[index] = created;
      return created;
    },
    ref(create: () => RefSlot): RefSlot {
      const index = cursor;
      cursor += 1;
      const existing = refs[index];
      if (existing !== undefined) return existing;
      const created = create();
      refs[index] = created;
      return created;
    },
  };
});

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();

  return {
    ...actual,
    useCallback(callback: unknown) {
      return callback;
    },
    useEffect() {
      return undefined;
    },
    useReducer(reducer: (state: unknown, action: unknown) => unknown, initial: unknown) {
      const slot = hooks.reducer(() => {
        const created: ReducerSlot = {
          state: initial,
          reducer,
          dispatch: (action) => {
            created.state = created.reducer(created.state, action);
          },
        };
        return created;
      });
      slot.reducer = reducer;
      return [slot.state, slot.dispatch];
    },
    useRef(initial: unknown) {
      return hooks.ref(() => ({ current: initial }));
    },
  };
});

const client = vi.hoisted(() => ({
  changeThread: vi.fn(),
  fetchThread: vi.fn(),
  fetchThreads: vi.fn(),
  newThread: vi.fn(),
  removeThread: vi.fn(),
  renameThread: vi.fn(),
}));

vi.mock("@/src/ui/agent/chat-client", () => client);

vi.mock("@/src/ui/changes/ChangesProvider", () => ({
  useLiveData: () => ({ data: null, reload: vi.fn() }),
}));

import { useChatThreads } from "./useChatThreads";

function summary(id: string): ChatThreadSummary {
  return {
    id,
    title: "New chat",
    context: null,
    lastActivityAt: "2026-12-09T10:00:00.000Z",
    archivedAt: null,
    branchedFrom: null,
  };
}

function agentThread(id: string): AgentThread {
  return {
    ...summary(id),
    runId: null,
    status: "idle",
    abortReason: null,
    messages: [],
  };
}

function RenderThreads(
  overrides: {
    organizationId?: string;
    showThread?: (thread: AgentThread) => void;
    clearThread?: () => void;
    endStream?: () => Promise<void>;
  } = {},
) {
  hooks.begin();
  return useChatThreads({
    organizationId: overrides.organizationId ?? "org-1",
    showThread: overrides.showThread ?? vi.fn(),
    clearThread: overrides.clearThread ?? vi.fn(),
    endStream: overrides.endStream ?? vi.fn(() => Promise.resolve()),
  });
}

beforeEach(() => {
  hooks.reset();
  vi.clearAllMocks();
  client.fetchThreads.mockResolvedValue({ threads: [] });
  client.fetchThread.mockImplementation((threadId: string) =>
    Promise.resolve(agentThread(threadId)),
  );
  client.newThread.mockResolvedValue({ thread: summary("thread-new") });
  client.changeThread.mockResolvedValue({ thread: summary("thread-1") });
  client.removeThread.mockResolvedValue({ deleted: true });
  client.renameThread.mockResolvedValue({ thread: summary("thread-1") });
});

describe("changing the open chat while a stream runs", () => {
  it("stops the stream before opening another chat", async () => {
    const events: string[] = [];
    const endStream = vi.fn(() => {
      events.push("stop");
      return Promise.resolve();
    });
    client.fetchThread.mockImplementation((threadId: string) => {
      events.push("fetch");
      return Promise.resolve(agentThread(threadId));
    });

    const session = RenderThreads({ endStream });
    await session.openThread("thread-1");

    expect(events.slice(0, 2)).toEqual(["stop", "fetch"]);
  });

  it("stops the stream before starting a new conversation", async () => {
    const events: string[] = [];
    const endStream = vi.fn(() => {
      events.push("stop");
      return Promise.resolve();
    });
    client.newThread.mockImplementation(() => {
      events.push("new");
      return Promise.resolve({ thread: summary("thread-new") });
    });

    const session = RenderThreads({ endStream });
    await session.createThread();

    expect(events).toEqual(["stop", "new"]);
  });

  it("stops the stream before archiving the open conversation", async () => {
    const events: string[] = [];
    const endStream = vi.fn(() => {
      events.push("stop");
      return Promise.resolve();
    });

    await RenderThreads({ endStream }).openThread("thread-1");
    events.length = 0;

    client.changeThread.mockImplementation(() => {
      events.push("archive");
      return Promise.resolve({ thread: summary("thread-1") });
    });
    const session = RenderThreads({ endStream });
    await session.setArchived("thread-1", true);

    expect(events.slice(0, 2)).toEqual(["stop", "archive"]);
  });

  it("stops the stream before deleting the open conversation", async () => {
    const events: string[] = [];
    const endStream = vi.fn(() => {
      events.push("stop");
      return Promise.resolve();
    });

    await RenderThreads({ endStream }).openThread("thread-1");
    events.length = 0;

    client.removeThread.mockImplementation(() => {
      events.push("delete");
      return Promise.resolve({ deleted: true });
    });
    const session = RenderThreads({ endStream });
    await session.removeSelected();

    expect(events.slice(0, 2)).toEqual(["stop", "delete"]);
  });

  it("keeps the stream when archiving a different conversation", async () => {
    const events: string[] = [];
    const endStream = vi.fn(() => {
      events.push("stop");
      return Promise.resolve();
    });

    await RenderThreads({ endStream }).openThread("thread-1");
    events.length = 0;

    client.changeThread.mockImplementation(() => {
      events.push("archive");
      return Promise.resolve({ thread: summary("thread-2") });
    });
    const session = RenderThreads({ endStream });
    await session.setArchived("thread-2", true);

    expect(events).toEqual(["archive"]);
  });
});
