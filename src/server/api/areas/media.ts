import { Hono } from "hono";

import { getSessionAccount } from "@/lib/identity/account";
import { mediaDeletable, mediaReadable, mediaUploadRefusal } from "@/lib/media/rules";
import { createMedia, deleteMedia, findMediaById, mediaStore } from "@/lib/media/service";
import { getWorkspaceForUser, workspaceWriteDecision } from "@/lib/workspace/access";

const media = new Hono()

  .post("/", async (c) => {
    const account = await getSessionAccount();
    if (!account) {
      return c.json({ error: "Sign in to add a file." }, 401);
    }

    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return c.json({ error: "That upload could not be read." }, 400);
    }

    const workspaceId = form.get("workspaceId");
    if (typeof workspaceId !== "string" || workspaceId.length === 0) {
      return c.json({ error: "Name the workspace this file is for." }, 400);
    }

    const file = form.get("file");
    if (!(file instanceof File)) {
      return c.json({ error: "Attach the file to store." }, 400);
    }

    const access = await getWorkspaceForUser(workspaceId, account.session.user.id);
    if (!access) {
      return c.json({ error: "That workspace could not be found." }, 404);
    }

    const { readOnly } = workspaceWriteDecision(access);
    if (readOnly) {
      return c.json({ error: "This workspace is read-only, so its files cannot change." }, 403);
    }

    const store = mediaStore();
    if (!store.ok) {
      return c.json({ error: store.error }, 503);
    }

    const refusal = mediaUploadRefusal({ contentType: file.type, byteSize: file.size });
    if (refusal) {
      return c.json({ error: refusal }, 400);
    }

    const created = await createMedia({
      storage: store.storage,
      uploadedByUserId: account.session.user.id,
      organizationId: access.workspace.orgId,
      contentType: file.type,
      byteSize: file.size,
      body: await file.arrayBuffer(),
    });

    return c.json({ id: created.id, url: `/api/media/${created.id}` }, 201, {
      "cache-control": "no-store",
    });
  })

  .get("/:id", async (c) => {
    const id = c.req.param("id");

    const account = await getSessionAccount();
    if (!account) {
      return c.json({ error: "Sign in to open this file." }, 401);
    }

    // findMediaById is imported from service; need db. But service uses db. Fine.
    const row = await findMediaById(id);
    const readable =
      row !== null &&
      mediaReadable({
        media: row,
        viewer: {
          userId: account.session.user.id,
          organizationIds: account.teams.map((team) => team.id),
        },
      });
    if (!row || !readable) {
      return c.json({ error: "That file could not be found." }, 404);
    }

    const store = mediaStore();
    if (!store.ok) {
      return c.json({ error: store.error }, 503);
    }

    const stored = await store.storage.get(row.storageKey);
    if (!stored) {
      return c.json({ error: "That file could not be found." }, 404);
    }

    return new Response(stored.body, {
      headers: {
        "content-type": row.mimeType,
        "content-disposition": "inline",
        "content-security-policy": "default-src 'none'",
        "x-content-type-options": "nosniff",
        "cache-control": "private, max-age=0, must-revalidate",
      },
    });
  })

  .delete("/:id", async (c) => {
    const id = c.req.param("id");

    const account = await getSessionAccount();
    if (!account) {
      return c.json({ error: "Sign in to remove this file." }, 401);
    }

    const row = await findMediaById(id);
    if (!row || !mediaDeletable({ media: row, requesterId: account.session.user.id })) {
      return c.json({ error: "That file could not be found." }, 404);
    }

    const store = mediaStore();
    if (!store.ok) {
      return c.json({ error: store.error }, 503);
    }

    await deleteMedia({ storage: store.storage, file: row });

    return new Response(null, { status: 204 });
  });

export { media };
