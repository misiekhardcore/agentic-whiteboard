import {
  projectionReferencesMedia,
  sharedWorkspaceAccess,
  workspaceReadOnly,
} from "@v2/capabilities";
import type { WorkspaceRecord } from "@v2/capabilities";
import {
  MediaStorageError,
  mintRoomToken,
  ROOM_TOKEN_TTL_SECONDS,
  roomPermissionFor,
} from "@v2/contracts";
import { createApp } from "@v2/http/app";

import { resolveCanvasService } from "@/src/server/canvas-service";
import { getDependencies } from "@/src/server/dependencies";
import { probeDocService, resolveDocService } from "@/src/server/doc-service";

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

      let referenced: boolean;
      try {
        const snapshot = await dependencies.rooms.snapshot({
          kind: "doc",
          id: workspace.docRoomId,
          organizationId: workspace.organizationId,
        });
        referenced = projectionReferencesMedia(snapshot.content, id);
      } catch {
        referenced = false;
      }

      if (!referenced) return c.json({ error: "That image could not be found." }, 404, NO_STORE);

      const row = await dependencies.mediaRows.findById(id);
      if (row === null || row.organizationId !== workspace.organizationId) {
        return c.json({ error: "That image could not be found." }, 404, NO_STORE);
      }

      try {
        const stored = await dependencies.media.read(row.storageKey);
        if (stored === null) {
          return c.json({ error: "That image could not be found." }, 404, NO_STORE);
        }

        return new Response(stored.body, {
          headers: {
            "content-type": row.contentType,
            "content-disposition": "inline",
            "content-security-policy": "default-src 'none'",
            "x-content-type-options": "nosniff",
            "cache-control": "private, max-age=0, must-revalidate",
          },
        });
      } catch (error) {
        const message =
          error instanceof MediaStorageError
            ? error.message
            : "The image could not be stored right now.";
        return c.json({ error: message }, 503, NO_STORE);
      }
    });
}
