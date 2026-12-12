import type { AuditSurface } from "./audit";
import type { Change } from "./changes";

export const APPROVAL_KINDS = ["destructive", "always"] as const;

export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

export type InputSchema<Input> = {
  safeParse(value: unknown): SafeParseResult<Input>;
};

export type SafeParseResult<Input> =
  { success: true; data: Input } | { success: false; error: unknown };

export type RefusalCode =
  | "not-found"
  | "invalid-input"
  | "read-only"
  | "forbidden"
  | "conflict"
  | "unavailable"
  | "too-large"
  | "limit-reached"
  | "unsupported-type";

export type Refusal = {
  ok: false;
  code: RefusalCode;
  error: string;
  hint?: string;
  fieldErrors?: Record<string, string>;
};

export type Success<Output> = { ok: true } & Output;

export type Result<Output> = Success<Output> | Refusal;

export type Capability<Context, Input, Output, Resource> = {
  name: string;
  description: string;
  input: InputSchema<Input>;
  approval?: ApprovalKind;
  surface?: AuditSurface;
  ownerRecordsChange?: boolean;
  authorize?: (context: Context, input: Input) => Promise<Resource | null> | Resource | null;
  run: (
    context: Context,
    input: Input,
    resource: Resource,
  ) => Promise<Result<Output>> | Result<Output>;
  changes?: (output: Output) => readonly Change[];
};
