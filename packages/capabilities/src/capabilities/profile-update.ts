import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { PersonProfile } from "../context";
import { defineCapability } from "../define";
import { removeImage, storeImage } from "../media/images";
import { avatarImage } from "../profile/avatar";
import { refusal, success } from "../result";

export const PROFILE_NAME_MAX = 80;

export const profileUpdate = defineCapability<
  {
    name?: string;
    image?: { contentType: string; bytes: unknown } | null;
  },
  { name: string; image: string | null },
  PersonProfile | typeof AGENT_CALL
>({
  name: "profile.update",
  description: "Change the person's name and picture.",
  ports: ["people", "media", "mediaRows"],
  input: z.object({
    name: z.string().max(PROFILE_NAME_MAX).optional(),
    image: z.any().optional(),
  }),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;
    if (context.people === undefined) return null;
    return context.people.profile(context.actor.userId);
  },
  run: async (context, input, profile) => {
    if (profile === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["profile.update"]);
    }

    const people = context.people;
    if (people === undefined) {
      return refusal("unavailable", "The profile is not available here.");
    }

    if (!can(context.actor, "profile.update", { userId: profile.userId })) {
      return refusal("forbidden", "You can only change your own profile.");
    }

    let name: string | undefined;
    if (input.name !== undefined) {
      name = input.name.trim();
      if (name.length === 0) {
        return refusal("invalid-input", "Give yourself a display name.", {
          fieldErrors: { name: "Give yourself a display name." },
        });
      }
    }

    let image: string | null | undefined;
    if (input.image === null) {
      image = null;
    } else if (input.image !== undefined) {
      const uploaded = avatarImage(input.image);
      if (!uploaded.ok) return uploaded;

      const stored = await storeImage(context, {
        accountId: context.actor.accountId,
        uploadedByUserId: profile.userId,
        contentType: uploaded.contentType,
        bytes: uploaded.bytes,
      });
      if (!stored.ok) return stored;

      image = stored.url;
    }

    if (name === undefined && image === undefined) {
      return refusal("invalid-input", "Change your name or your picture.");
    }

    await people.updateProfile({ userId: profile.userId, name, image });

    if (image !== undefined) await removeImage(context, profile.image);

    return success({
      name: name ?? profile.name,
      image: image === undefined ? profile.image : image,
    });
  },
  changes: () => [{ key: CHANGE_KEYS.profile, scope: "person" }],
});
