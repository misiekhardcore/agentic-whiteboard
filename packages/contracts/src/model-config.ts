export const MODEL_PROVIDERS = ["openai", "groq"] as const;

export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

export type ModelConfigView = {
  mask: string;
  provider: ModelProvider;
  baseUrl: string | null;
  modelName: string;
  configured: boolean;
  lastFailureReason: string | null;
  lastFailedAt: string | null;
};
