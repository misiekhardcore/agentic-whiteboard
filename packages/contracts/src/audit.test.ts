import { describe, expect, it } from "vitest";

import {
  AUDIT_OUTCOMES,
  AUDIT_SURFACES,
  MAX_AUDIT_IDS,
  auditSummary,
  isAuditSurface,
  isContentChangeKind,
  isWorkspaceChangeKind,
} from "./audit";

describe("the audit vocabulary", () => {
  it("names three surfaces and the outcomes a call can leave", () => {
    expect(AUDIT_SURFACES).toEqual(["WORKSPACE", "DOC", "CANVAS"]);
    expect(AUDIT_OUTCOMES).toContain("SUCCEEDED");
    expect(AUDIT_OUTCOMES).toContain("REFUSED");
    expect(isAuditSurface("DOC")).toBe(true);
    expect(isAuditSurface("doc")).toBe(false);
  });

  it("separates workspace lifecycle kinds from content kinds", () => {
    expect(isWorkspaceChangeKind("STAGE_MOVED")).toBe(true);
    expect(isWorkspaceChangeKind("DOC_EDITED")).toBe(false);
    expect(isContentChangeKind("DOC_EDITED")).toBe(true);
    expect(isContentChangeKind("RENAMED")).toBe(false);
  });
});

describe("an audit summary", () => {
  it("counts each kind of change and keeps the ids unique", () => {
    expect(
      auditSummary({ added: 2, modified: 1, ids: ["block-a", "block-a", "block-b"] }),
    ).toMatchObject({
      added: 2,
      modified: 1,
      removed: 0,
      ids: ["block-a", "block-b"],
      totalIds: 2,
    });
  });

  it("keeps at most fifty ids and still states the total", () => {
    const ids = Array.from({ length: 75 }, (_, index) => `block-${index}`);

    const summary = auditSummary({ added: 75, ids });

    expect(summary?.ids).toHaveLength(MAX_AUDIT_IDS);
    expect(summary?.totalIds).toBe(75);
    expect(summary?.added).toBe(75);
  });

  it("is nothing when the commit changed nothing", () => {
    expect(auditSummary({ added: 0, modified: 0, removed: 0, ids: [] })).toBeNull();
  });

  it("does not count a negative number", () => {
    expect(auditSummary({ added: -3, ids: ["block-a"] })?.added).toBe(0);
  });
});
