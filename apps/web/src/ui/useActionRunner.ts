import { useTransition } from "react";

import { runAction } from "./runAction";
import type { ActionOutcome } from "./runAction";

export function useActionRunner(onError?: (error: string) => void) {
  const [pending, startTransition] = useTransition();

  function run<S>(change: () => Promise<ActionOutcome<S>>, onSuccess?: (result: S) => void): void {
    startTransition(async () => {
      await runAction(change, onSuccess, onError);
    });
  }

  return { pending, run };
}
