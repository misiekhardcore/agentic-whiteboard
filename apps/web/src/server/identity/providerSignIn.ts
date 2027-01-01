import { auth, socialProviderConfigured } from "./auth";

export type OAuthProvider = "github" | "google";

const PROVIDERS: readonly OAuthProvider[] = ["github", "google"];

export function isOAuthProvider(value: string): value is OAuthProvider {
  return (PROVIDERS as readonly string[]).includes(value);
}

export function enabledProviders(): OAuthProvider[] {
  return PROVIDERS.filter(socialProviderConfigured);
}

export async function startProviderSignIn({
  provider,
  redirectTo,
  headers,
}: {
  provider: OAuthProvider;
  redirectTo: string;
  headers: Headers;
}): Promise<{ url?: string }> {
  try {
    const result = await auth.api.signInSocial({
      body: {
        provider,
        callbackURL: redirectTo,
        errorCallbackURL: "/sign-in",
      },
      headers,
    });

    return { url: result.url };
  } catch (error) {
    console.error(`[identity] ${provider} sign-in could not start:`, error);
    return {};
  }
}
