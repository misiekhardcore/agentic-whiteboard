type Refusal = { ok: false; error: string };

export type ActionOutcome<S = unknown> = ({ ok: true } & S) | Refusal;

export async function runAction<S>(
  change: () => Promise<ActionOutcome<S>>,
  onSuccess?: (result: S) => void,
  onError?: (error: string) => void,
): Promise<void> {
  const result = await change();
  if (!result.ok) {
    onError?.(result.error);
    return;
  }

  onSuccess?.(result);
}
