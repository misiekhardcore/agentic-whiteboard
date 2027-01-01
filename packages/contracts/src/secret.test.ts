import { expectTypeOf, it } from "vitest";

import type { OrganizationSecretsView, SecretView } from "./secret";

type SecretNamedField = Extract<
  keyof SecretView | keyof OrganizationSecretsView,
  "key" | `key${string}` | `${string}cipher${string}`
>;

it("has no field in the secret views that can hold the key or its ciphertext", () => {
  expectTypeOf<SecretNamedField>().toEqualTypeOf<never>();
});
