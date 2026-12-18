import type { OrganizationSecretRecord, SecretStores } from "@v2/db";
import { seal } from "@v2/secrets";

export const KEK_BASE64 = Buffer.alloc(32, 7).toString("base64");
export const KEK = Buffer.from(KEK_BASE64, "base64");

export function aSecret(
  overrides: Partial<OrganizationSecretRecord> = {},
): OrganizationSecretRecord {
  const organizationId = overrides.organizationId ?? "org-1";

  return {
    organizationId,
    useCase: "chat",
    provider: "openrouter",
    baseUrl: "https://org.example/v1",
    modelName: "org-model",
    keyCiphertext: seal("org-secret-key", { kek: KEK, organizationId }),
    keyMask: "••••-key",
    updatedByUserId: "user-1",
    updatedAt: new Date("2026-12-18T00:00:00.000Z"),
    lastFailureReason: null,
    lastFailedAt: null,
    ...overrides,
  };
}

export function memorySecrets(records: OrganizationSecretRecord[]) {
  const failures: {
    organizationId: string;
    useCase: "chat" | "title";
    reason: string;
    at: Date;
  }[] = [];

  const store: SecretStores = {
    find: (organizationId) =>
      Promise.resolve(records.filter((record) => record.organizationId === organizationId)),
    findOne: ({ organizationId, useCase }) =>
      Promise.resolve(
        records.find(
          (record) => record.organizationId === organizationId && record.useCase === useCase,
        ) ?? null,
      ),
    save: () => Promise.resolve(),
    recordFailure: (input) => {
      failures.push(input);
      return Promise.resolve();
    },
  };

  return { store, records, failures };
}
