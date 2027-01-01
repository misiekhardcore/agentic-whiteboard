import { initialFormState } from "@/src/ui/forms/formState";
import type { FormState } from "@/src/ui/forms/formState";

export type AcceptInvitationFormState = FormState<{ invitationId?: string }>;

export const EMPTY_ACCEPT_INVITATION_FORM_STATE: AcceptInvitationFormState = initialFormState({
  invitationId: "",
});
