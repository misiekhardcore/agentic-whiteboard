export const MODEL_SOURCES = ["organization", "deployment"] as const;

export type ModelSource = (typeof MODEL_SOURCES)[number];

export const LLM_USAGE_STATUSES = ["success", "auth_error", "rate_limited"] as const;

export type LlmUsageStatus = (typeof LLM_USAGE_STATUSES)[number];
