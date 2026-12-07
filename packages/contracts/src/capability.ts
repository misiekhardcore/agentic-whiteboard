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

/**
 * The schema shapes a capability needs. They are structural rather than a
 * concrete library type so contracts stays dependency-free while Zod (or any
 * other schema) still satisfies them.
 */
export type InputSchema<Input> = {
  safeParse(value: unknown): SafeParseResult<Input>;
};

/**
 * The closed families whose actions the agent may not take. Who owns the action
 * decides the family, not risk: each one acts on the account rather than inside
 * a workspace, so an approval cannot lend the authority it needs.
 */
export const GUIDANCE_FAMILIES = ["billing", "organization", "profile", "credentials"] as const;

export type GuidanceFamily = (typeof GUIDANCE_FAMILIES)[number];

/** One instruction: the page, the control and what pressing it will do. */
export type GuidanceStep = {
  /** The page as the interface names it, such as "Settings → Members". */
  page: string;
  /** The control as it is labelled. */
  control: string;
  /** What will happen once it is pressed. */
  outcome: string;
};

/**
 * What the agent answers when a person asks for an account-level action. It is
 * content, held in code beside the capability and versioned with the routes,
 * never written by the model.
 */
export type GuidanceRecord = {
  /** The closed family the action belongs to; its reason lives there. */
  family: GuidanceFamily;
  /** The in-app route the card's button opens. */
  route: string;
  /** The button's label. */
  action: string;
  /** The ordered instructions the card lists. */
  steps: readonly GuidanceStep[];
};

/**
 * Why a capability the agent must not call gets no card: it names the control
 * and stops, because a card would imply it could arrange the action.
 */
export type HumanOnlyDeclaration = {
  /** A key into the recorded reasons; the reason itself is held once, there. */
  reason: string;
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
  /**
   * Present when an agent caller reached an account-owned capability: the
   * answer is the capability's guidance record, not a hidden tool and not a
   * parked approval.
   */
  guidance?: GuidanceRecord;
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
   * When set, an agent call stops before it runs and waits for a person's
   * answer. The declaration is the only source of approval, and the tool's own
   * description is what the person reads.
   */
  approval?: ApprovalKind;
  /**
   * The answer the agent gives instead of acting: the page, the controls and
   * what will happen. Declared beside `callers`, never written by the model.
   */
  guidance?: GuidanceRecord;
  /**
   * The record that the agent must not take this action and cannot usefully
   * route it: it names the control and stops, with no card.
   */
  humanOnly?: HumanOnlyDeclaration;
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
};
