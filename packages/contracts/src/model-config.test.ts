import { expectTypeOf, it } from "vitest";

import type { ModelConfigView } from "./model-config";

type SecretNamedField = Extract<
  keyof ModelConfigView,
  "key" | `key${string}` | `${string}cipher${string}`
>;

it("has no field in the model config view that can hold the key or its ciphertext", () => {
  expectTypeOf<SecretNamedField>().toEqualTypeOf<never>();
});
