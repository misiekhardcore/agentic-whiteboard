import { can, sharedMediaAllowed, sharedWorkspaceAccess } from "@v2/capabilities";
import type { WorkspaceRecord } from "@v2/capabilities";
import { ROOM_TOKEN_TTL_SECONDS } from "@v2/contracts";
import { createApp } from "@v2/http/app";

import { resolveCanvasService } from "@/src/server/canvas-service";
import { getDependencies } from "@/src/server/dependencies";
import { probeDocService, resolveDocService } from "@/src/server/doc-service";
import { deliverMedia } from "@/src/server/media-delivery";
import { mintWorkspaceRoomToken } from "@/src/server/room-token";

const NO_STORE = { "cache-control": "no-store" } as const;
const SHARE_REFUSED = "That share link is no longer active.";

async function sharedWorkspace(token: string): Promise<WorkspaceRecord | null> {
  if (token.length === 0) return null;
  return getDependencies().shares.resolve(token);
}

function sharedAccessFor(workspace: WorkspaceRecord, action: "doc_read" | "canvas_read") {
  const access = sharedWorkspaceAccess(workspace);
  const principal = { type: "share", organizationId: workspace.organizationId } as const;

  return can(principal, action, access) ? access : null;
}

export function shareApp() {
  return createApp()
    .get("/:token/doc/token", async (c) => {
      const workspace = await sharedWorkspace(c.req.param("token"));
      if (workspace === null) return c.json({ error: SHARE_REFUSED }, 404, NO_STORE);

      const access = sharedAccessFor(workspace, "doc_read");
      if (access === null) return c.json({ error: SHARE_REFUSED }, 404, NO_STORE);

      const service = resolveDocService();
      if (service === null) {
        return c.json({ error: "The document service is not configured." }, 503, NO_STORE);
      }

      if (!(await probeDocService(service))) {
        return c.json({ error: "The document service is not answering right now." }, 503, NO_STORE);
      }

      const now = Date.now();
      const { token, readOnly } = mintWorkspaceRoomToken({
        audience: "doc",
        secret: service.secret,
        userId: `share:${workspace.id}`,
        roomId: workspace.docRoomId,
        organizationId: workspace.organizationId,
        permission: access.permission,
        archived: access.archived,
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
        { headers: NO_STORE },
      );
    })
    .get("/:token/canvas/token", async (c) => {
      const workspace = await sharedWorkspace(c.req.param("token"));
      if (workspace === null) return c.json({ error: SHARE_REFUSED }, 404, NO_STORE);

      const access = sharedAccessFor(workspace, "canvas_read");
      if (access === null) return c.json({ error: SHARE_REFUSED }, 404, NO_STORE);

      const service = resolveCanvasService();
      if (service === null) {
        return c.json({ error: "The canvas service is not configured." }, 503, NO_STORE);
      }

      const { token, readOnly } = mintWorkspaceRoomToken({
        audience: "canvas",
        secret: service.secret,
        userId: `share:${workspace.id}`,
        roomId: workspace.id,
        organizationId: workspace.organizationId,
        permission: access.permission,
        archived: access.archived,
      });

      return c.json({ url: service.wsUrl, token, readOnly }, { headers: NO_STORE });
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
        return deliverMedia(dependencies.media, null);
      }

      return deliverMedia(dependencies.media, row);
    });
}
