import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";

export function useSyncedState<T>(
  propValue: T,
  actionValue: T | undefined,
  serialize: (value: T) => string = (value) => JSON.stringify(value),
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState(propValue);
  const [trackedProp, setTrackedProp] = useState(serialize(propValue));
  const [trackedAction, setTrackedAction] = useState(
    actionValue === undefined ? undefined : serialize(actionValue),
  );

  const propSignature = serialize(propValue);
  const actionSignature = actionValue === undefined ? undefined : serialize(actionValue);

  if (propSignature !== trackedProp) {
    setTrackedProp(propSignature);
    setValue(propValue);
  } else if (actionSignature !== undefined && actionSignature !== trackedAction) {
    setTrackedAction(actionSignature);
    setValue(actionValue as T);
  }

  return [value, setValue];
}
