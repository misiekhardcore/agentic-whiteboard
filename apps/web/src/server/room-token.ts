import { mintRoomToken, roomPermissionFor, workspaceReadOnly } from "@v2/contracts";
import type { RoomAudience, WorkspacePermission } from "@v2/contracts";

export function mintWorkspaceRoomToken(input: {
  audience: RoomAudience;
  secret: string;
  userId: string;
  roomId: string;
  organizationId: string;
  permission: WorkspacePermission;
  archived: boolean;
  now?: number;
}): { token: string; readOnly: boolean } {
  const readOnly = workspaceReadOnly(input);
  const token = mintRoomToken({
    audience: input.audience,
    userId: input.userId,
    roomId: input.roomId,
    organizationId: input.organizationId,
    permission: roomPermissionFor(input.permission),
    readOnly,
    secret: input.secret,
    now: input.now,
  });

  return { token, readOnly };
}
