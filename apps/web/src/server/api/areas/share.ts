import { sharedMediaAllowed, sharedWorkspaceAccess, workspaceReadOnly } from "@v2/capabilities";
import type { WorkspaceRecord } from "@v2/capabilities";
import { mintRoomToken, ROOM_TOKEN_TTL_SECONDS, roomPermissionFor } from "@v2/contracts";
import { createApp } from "@v2/http/app";

import { resolveCanvasService } from "@/src/server/canvas-service";
import { getDependencies } from "@/src/server/dependencies";
import { probeDocService, resolveDocService } from "@/src/server/doc-service";
import { deliverStoredMedia, mediaNotFound } from "@/src/server/media-delivery";

const NO_STORE = { "cache-control": "no-store" } as const;
const SHARE_REFUSED = "That share link is no longer active.";

async function sharedWorkspace(token: string): Promise<WorkspaceRecord | null> {
  if (token.length === 0) return null;
  return getDependencies().shares.resolve(token);
}

export function shareApp() {
  return createApp()
    .get("/:token/doc/token", async (c) => {
      const workspace = await sharedWorkspace(c.req.param("token"));
      if (workspace === null) return c.json({ error: SHARE_REFUSED }, 404, NO_STORE);

      const service = resolveDocService();
      if (service === null) {
        return c.json({ error: "The document service is not configured." }, 503, NO_STORE);
      }

      if (!(await probeDocService(service))) {
        return c.json({ error: "The document service is not answering right now." }, 503, NO_STORE);
      }

      const access = sharedWorkspaceAccess(workspace);
      const readOnly = workspaceReadOnly(access);
      const now = Date.now();
      const token = mintRoomToken({
        audience: "doc",
        userId: `share:${workspace.id}`,
        roomId: workspace.docRoomId,
        organizationId: workspace.organizationId,
        permission: roomPermissionFor(access.permission),
        readOnly,
        secret: service.secret,
        now,
      });

      return c.json(
        {
          url: service.wsUrl,
          token,
          documentName: workspace.docRoomId,
          readOnly,
          expiresAt: Math.floor(now / 1000) + ROOM_TOKEN_TTL_SECONDS,
        },
        { headers: { "cache-control": "no-store" } },
      );
    })
    .get("/:token/canvas/token", async (c) => {
      const workspace = await sharedWorkspace(c.req.param("token"));
      if (workspace === null) return c.json({ error: SHARE_REFUSED }, 404, NO_STORE);

      const service = resolveCanvasService();
      if (service === null) {
        return c.json({ error: "The canvas service is not configured." }, 503, NO_STORE);
      }

      const access = sharedWorkspaceAccess(workspace);
      const readOnly = workspaceReadOnly(access);
      const token = mintRoomToken({
        audience: "canvas",
        userId: `share:${workspace.id}`,
        roomId: workspace.id,
        organizationId: workspace.organizationId,
        permission: roomPermissionFor(access.permission),
        readOnly,
        secret: service.secret,
      });

      return c.json(
        { url: service.wsUrl, token, readOnly },
        { headers: { "cache-control": "no-store" } },
      );
    })
    .get("/:token/media/:id", async (c) => {
      const workspace = await sharedWorkspace(c.req.param("token"));
      if (workspace === null) return c.json({ error: SHARE_REFUSED }, 404, NO_STORE);

      const id = c.req.param("id");
      const dependencies = getDependencies();

      const projection = await dependencies.rooms
        .snapshot({
          kind: "doc",
          id: workspace.docRoomId,
          organizationId: workspace.organizationId,
        })
        .then(
          (snapshot) => snapshot.content,
          () => null,
        );

      const row = await dependencies.mediaRows.findById(id);
      if (
        row === null ||
        !sharedMediaAllowed({
          projection,
          mediaId: id,
          workspaceOrganizationId: workspace.organizationId,
          mediaOrganizationId: row.organizationId,
        })
      ) {
        return mediaNotFound();
      }

      return deliverStoredMedia(dependencies.media, row);
    });
}
