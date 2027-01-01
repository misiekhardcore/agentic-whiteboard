import type { FormState } from "@/src/ui/forms/formState";

export type SignInFormState = FormState<{ email?: string }>;

export type SignUpFormState = FormState<{ name?: string; email?: string }>;

export type RequestPasswordResetFormState = FormState<{ email?: string }>;

export type ResetPasswordFormState = FormState<{ password?: string }>;
