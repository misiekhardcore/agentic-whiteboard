import { describe, expect, it } from "vitest";

import { readApplyRequest } from "./apply-request";

const actor = { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" };
const agent = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  userId: "user-1",
};

describe("reading an apply request", () => {
  it("reads the actor, the request key and the operations", () => {
    const request = readApplyRequest({
      actor,
      idempotencyKey: "op-1",
      ops: [{ kind: "append-block", payload: {} }],
    });

    expect(request).toEqual({
      actor,
      idempotencyKey: "op-1",
      ops: [{ kind: "append-block", payload: {} }],
      mode: "auto",
      proposalId: null,
      approvedByUserId: null,
    });
  });

  it("reads the proposal and the approving person of an applied change", () => {
    const request = readApplyRequest({
      actor: agent,
      idempotencyKey: "op-1",
      proposalId: "proposal-1",
      approvedByUserId: "user-2",
      ops: [],
    });

    expect(request).toMatchObject({ proposalId: "proposal-1", approvedByUserId: "user-2" });
  });

  it("refuses an attribution that is not text", () => {
    expect(
      readApplyRequest({ actor: agent, idempotencyKey: "op-1", proposalId: 7, ops: [] }),
    ).toBeNull();
    expect(
      readApplyRequest({ actor: agent, idempotencyKey: "op-1", approvedByUserId: {}, ops: [] }),
    ).toBeNull();
  });

  it("reads the apply mode the service decides by", () => {
    expect(
      readApplyRequest({
        actor,
        idempotencyKey: "op-1",
        mode: "client",
        ops: [],
      })?.mode,
    ).toBe("client");

    expect(
      readApplyRequest({ actor, idempotencyKey: "op-1", mode: "sideways", ops: [] }),
    ).toBeNull();
  });

  it("refuses a body that is not an object", () => {
    expect(readApplyRequest(null)).toBeNull();
    expect(readApplyRequest([])).toBeNull();
    expect(readApplyRequest("apply")).toBeNull();
  });

  it("refuses an actor the contracts do not recognise", () => {
    expect(
      readApplyRequest({ actor: { type: "robot" }, idempotencyKey: "op-1", ops: [] }),
    ).toBeNull();
    expect(readApplyRequest({ actor, idempotencyKey: "op-1" })).toBeNull();
  });

  it("refuses an actor that names no membership", () => {
    expect(
      readApplyRequest({
        actor: { type: "user", userId: "user-1", organizationId: "org-1" },
        idempotencyKey: "op-1",
        ops: [],
      }),
    ).toBeNull();
    expect(
      readApplyRequest({
        actor: {
          type: "agent",
          runId: "run-1",
          organizationId: "org-1",
          userId: "user-1",
        },
        idempotencyKey: "op-1",
        ops: [],
      }),
    ).toBeNull();
  });

  it("refuses a request key outside the pattern", () => {
    expect(readApplyRequest({ actor, idempotencyKey: "two words", ops: [] })).toBeNull();
    expect(readApplyRequest({ actor, idempotencyKey: "", ops: [] })).toBeNull();
  });

  it("refuses an operation without a kind", () => {
    expect(readApplyRequest({ actor, idempotencyKey: "op-1", ops: [{ payload: {} }] })).toBeNull();
    expect(readApplyRequest({ actor, idempotencyKey: "op-1", ops: ["append-block"] })).toBeNull();
  });

  it("refuses an operation whose payload is not JSON", () => {
    expect(
      readApplyRequest({
        actor,
        idempotencyKey: "op-1",
        ops: [{ kind: "append-block", payload: undefined }],
      }),
    ).toBeNull();
  });
});
