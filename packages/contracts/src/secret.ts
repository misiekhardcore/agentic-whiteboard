export const MODEL_PROVIDERS = ["openai", "openrouter", "groq", "gemini"] as const;

export const SECRET_USE_CASES = ["chat", "title"] as const;

export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

export type SecretUseCase = (typeof SECRET_USE_CASES)[number];

export type SecretView = {
  mask: string;
  provider: ModelProvider;
  baseUrl: string | null;
  modelName: string;
  configured: boolean;
  lastFailureReason: string | null;
  lastFailedAt: string | null;
};

export type OrganizationSecretsView = {
  chat: SecretView;
  title: SecretView;
};
