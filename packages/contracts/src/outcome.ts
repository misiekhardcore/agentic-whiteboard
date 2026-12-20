export type Outcome<Output = Record<never, never>, Detail = Record<never, never>> =
  ({ ok: true } & Output) | ({ ok: false } & Detail);
