import { FieldSeparator } from "@konopskidev/ui/components/field";

import { startOAuthAction } from "../actions";

import { ProviderButton } from "./provider-button";

import { enabledProviders } from "@/src/server/identity/providerSignIn";

export function SocialSignIn({ redirectTo }: { redirectTo?: string }) {
  const providers = enabledProviders();
  if (providers.length === 0) return null;

  return (
    <>
      <div className="flex flex-col gap-3">
        {providers.map((provider) => (
          <form key={provider} action={startOAuthAction}>
            <input type="hidden" name="provider" value={provider} />
            <input type="hidden" name="redirectTo" value={redirectTo ?? ""} />
            <ProviderButton provider={provider} />
          </form>
        ))}
      </div>
      <FieldSeparator>or</FieldSeparator>
    </>
  );
}
