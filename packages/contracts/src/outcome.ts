export type Outcome<Output = Record<string, unknown>, Detail = Record<string, unknown>> =
  ({ ok: true } & Output) | ({ ok: false } & Detail);
