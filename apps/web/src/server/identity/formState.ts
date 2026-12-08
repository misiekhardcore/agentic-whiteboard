export type AuthFormState = {
  error: string | null;
  notice?: string | null;
  values?: {
    email?: string;
    name?: string;
  };
};

export const EMPTY_AUTH_FORM_STATE: AuthFormState = { error: null };
