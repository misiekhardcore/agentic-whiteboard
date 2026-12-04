import type { Caller } from "./actor";
import type { Change } from "./changes";

/**
 * Whether a capability reads or writes. The effect decides the approval path:
 * reads run during reasoning, ordinary writes are committed, and a declared
 * approval parks the call until a person answers.
 */
export type Effect = "read" | "write";

/**
 * The two kinds of write that wait for a person, declared on the capability and
 * nowhere else. `destructive` removes something the product cannot restore;
 * `always` is reversible but must not happen silently. A prompt, a model
 * message or a tool argument cannot promote an ordinary write into a gate or
 * demote a gated one.
 */
export const APPROVAL_KINDS = ["destructive", "always"] as const;

export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

export function isApprovalKind(value: unknown): value is ApprovalKind {
  return typeof value === "string" && (APPROVAL_KINDS as readonly string[]).includes(value);
}

/**
 * What the approval card says, named from the row the capability authorized:
 * the operation, its exact target and what approving it will do. The model
 * contributes nothing to it.
 */
export type ApprovalCard = {
  /** The operation in words, e.g. "Archive workspace". */
  title: string;
  /** The exact target by name, never an id the person has to look up. */
  target: string;
  /** What happens when the change lands, in the person's terms. */
  consequence: string;
};

/**
 * The commit step's re-read: `ok` when the change is in the content or the row,
 * otherwise the sentence the tool result carries. A capability owns what its own
 * change looks like once applied, so verification is not a second copy of the
 * rule in the agent service.
 */
export type Verification = { ok: true } | { ok: false; error: string };

/**
 * The schema shapes a capability needs. They are structural rather than a
 * concrete library type so contracts stays dependency-free while Zod (or any
 * other schema) still satisfies them.
 */
export type InputSchema<Input> = {
  safeParse(value: unknown): SafeParseResult<Input>;
};

export type SafeParseResult<Input> =
  { success: true; data: Input } | { success: false; error: unknown };

export type OutputSchema<Output> = {
  parse(value: unknown): Output;
};

/**
 * Why an operation did not happen. A refusal is a value, not an exception: the
 * model has to be able to read it and a person has to see it in the interface.
 */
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

/**
 * One semantic operation. Its input, authorization and result are declared
 * here, so a person's click and an agent's tool call cannot validate, authorize
 * or answer differently.
 */
export type Capability<Context, Input, Output, Resource> = {
  /** The stored key and, later, the tool name. Renaming one breaks history. */
  name: string;
  /** Model-facing copy: when to call it and what it returns. */
  description: string;
  effect: Effect;
  /** Who may call it. Exposure is decided here, not by the caller. */
  callers: readonly Caller[];
  input: InputSchema<Input>;
  /** The success payload. The kernel owns the `ok` envelope, not the schema. */
  output: OutputSchema<Output>;
  /**
   * When set, an agent call parks until a person answers. The declaration is the
   * only source of approval; the card beside it is required and describes the
   * exact target.
   */
  approval?: ApprovalKind;
  approvalCard?: (context: Context, input: Input, resource: Resource) => ApprovalCard;
  /**
   * Loads and authorizes the row the handler then uses. `null` reports the
   * resource as missing rather than forbidden, so an answer never confirms that
   * another tenant's id exists.
   */
  authorize?: (context: Context, input: Input) => Promise<Resource | null> | Resource | null;
  run: (
    context: Context,
    input: Input,
    resource: Resource,
  ) => Promise<Result<Output>> | Result<Output>;
  /** The datasets a successful write changed. A read declares none. */
  changes?: (output: Output) => readonly Change[];
  /** Re-reads what the handler wrote, so a committed change is confirmed. */
  verify?: (context: Context, input: Input, output: Output) => Promise<Verification> | Verification;
};
