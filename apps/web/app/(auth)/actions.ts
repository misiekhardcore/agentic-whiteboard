"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import type {
  RequestPasswordResetFormState,
  ResetPasswordFormState,
  SignInFormState,
  SignUpFormState,
} from "./formState";

import { routes, signInPath } from "@/src/routes";
import {
  requestPasswordReset,
  resetPassword,
  signIn,
  signUp,
} from "@/src/server/identity/authentication";
import { isOAuthProvider, startProviderSignIn } from "@/src/server/identity/providerSignIn";
import { safeRedirectTo } from "@/src/server/identity/safeRedirectTo";
import { failedFormState, initialFormState } from "@/src/ui/forms/formState";

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export async function signInAction(
  _previous: SignInFormState,
  formData: FormData,
): Promise<SignInFormState> {
  const email = field(formData, "email").trim();
  const password = field(formData, "password");
  const redirectTo = safeRedirectTo(formData.get("redirectTo"));

  if (!email || !password) {
    return failedFormState({ email }, "Enter your email and password.");
  }

  const requestHeaders = await headers();
  const result = await signIn({ email, password, headers: requestHeaders });
  if (!result.ok) return failedFormState({ email }, result.error);

  redirect(redirectTo ?? routes.home);
}

export async function signUpAction(
  _previous: SignUpFormState,
  formData: FormData,
): Promise<SignUpFormState> {
  const name = field(formData, "name").trim();
  const email = field(formData, "email").trim();
  const password = field(formData, "password");
  const redirectTo = safeRedirectTo(formData.get("redirectTo"));

  if (!name || !email || !password) {
    return failedFormState({ name, email }, "Fill in your name, email, and password.");
  }

  const result = await signUp({ name, email, password, headers: await headers() });
  if (!result.ok) return failedFormState({ name, email }, result.error);

  redirect(redirectTo ?? routes.home);
}

export async function requestPasswordResetAction(
  _previous: RequestPasswordResetFormState,
  formData: FormData,
): Promise<RequestPasswordResetFormState> {
  const email = field(formData, "email").trim();

  if (!email) return failedFormState({ email }, "Enter your email address.");

  const result = await requestPasswordReset({ email, headers: await headers() });
  if (!result.ok) return failedFormState({ email }, result.error);

  return initialFormState({ email });
}

export async function resetPasswordAction(
  _previous: ResetPasswordFormState,
  formData: FormData,
): Promise<ResetPasswordFormState> {
  const token = field(formData, "token");
  const password = field(formData, "password");

  if (!token) {
    return failedFormState(
      { password: "" },
      "That link is invalid or has expired. Request a new one.",
    );
  }
  if (!password) return failedFormState({ password: "" }, "Enter a new password.");

  const result = await resetPassword({ token, password });
  if (!result.ok) return failedFormState({ password: "" }, result.error);

  redirect(`${signInPath()}?reset=1`);
}

export async function startOAuthAction(formData: FormData): Promise<void> {
  const provider = field(formData, "provider");
  const redirectTo = safeRedirectTo(formData.get("redirectTo")) ?? routes.home;

  if (!isOAuthProvider(provider)) redirect(signInPath());

  const result = await startProviderSignIn({
    provider,
    redirectTo,
    headers: await headers(),
  });

  if (result.url === undefined) {
    redirect(`${signInPath()}?error=provider`);
  }

  redirect(result.url);
}
