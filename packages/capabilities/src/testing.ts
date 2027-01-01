import { expect } from "vitest";

export const auditMatching = (subject: Record<string, unknown>): unknown =>
  expect.objectContaining(subject);
