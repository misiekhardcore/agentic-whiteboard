import type { Caller } from "./actor";
import type { Change } from "./changes";

export type Effect = "read" | "write";

export const APPROVAL_KINDS = ["destructive", "always"] as const;

export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

export type InputSchema<Input> = {
  safeParse(value: unknown): SafeParseResult<Input>;
};

export type SafeParseResult<Input> =
  { success: true; data: Input } | { success: false; error: unknown };

export type OutputSchema<Output> = {
  parse(value: unknown): Output;
};

export type RefusalCode =
  | "not-found"
  | "invalid-input"
  | "not-a-caller"
  | "read-only"
  | "forbidden"
  | "conflict"
  | "unavailable";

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
  effect: Effect;
  callers: readonly Caller[];
  input: InputSchema<Input>;
  output: OutputSchema<Output>;
  approval?: ApprovalKind;
  authorize?: (context: Context, input: Input) => Promise<Resource | null> | Resource | null;
  run: (
    context: Context,
    input: Input,
    resource: Resource,
  ) => Promise<Result<Output>> | Result<Output>;
  changes?: (output: Output) => readonly Change[];
};
