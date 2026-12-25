import { invoke, mediaCreate, mediaDelete, mediaRead } from "@v2/capabilities";
import { MAX_MEDIA_BYTES } from "@v2/contracts";
import { createApp, refusalHttp } from "@v2/http/app";

import { formBody } from "../body";

import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";

const NO_STORE = { "cache-control": "no-store" } as const;
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

type UploadForm = { workspaceId: string; file: File };

export function mediaApp() {
  return createApp()
    .post("/", formBody<UploadForm>(), async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to add a file." }, 401, NO_STORE);
      }

      const request = c.req.raw;
      const declaredLength = Number(request.headers.get("content-length") ?? "");
      if (
        Number.isFinite(declaredLength) &&
        declaredLength > MAX_MEDIA_BYTES + MULTIPART_OVERHEAD_BYTES
      ) {
        return c.json({ error: "That image is larger than 10 MB." }, 413, NO_STORE);
      }

      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        return c.json({ error: "That upload could not be read." }, 400, NO_STORE);
      }

      const workspaceId = form.get("workspaceId");
      if (typeof workspaceId !== "string" || workspaceId.length === 0) {
        return c.json({ error: "Name the workspace this file is for." }, 400, NO_STORE);
      }

      const file = form.get("file");
      if (!(file instanceof File)) {
        return c.json({ error: "Attach the file to store." }, 400, NO_STORE);
      }

      const result = await invoke(mediaCreate, capabilityContext(session, request.headers), {
        workspaceId,
        contentType: file.type,
        bytes: await file.arrayBuffer(),
      });

      if (!result.ok) {
        const reply = refusalHttp(result);
        return c.json(reply.body, reply.status, NO_STORE);
      }

      return c.json({ id: result.id }, 201, NO_STORE);
    })
    .get("/:id", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to open this file." }, 401, NO_STORE);
      }

      const id = c.req.param("id");
      const request = c.req.raw;
      const result = await invoke(mediaRead, capabilityContext(session, request.headers), { id });

      if (!result.ok) {
        const reply = refusalHttp(result);
        return c.json(reply.body, reply.status, NO_STORE);
      }

      return new Response(result.body, {
        headers: {
          "content-type": result.contentType,
          "content-disposition": "inline",
          "content-security-policy": "default-src 'none'",
          "x-content-type-options": "nosniff",
          "cache-control": "private, max-age=0, must-revalidate",
        },
      });
    })
    .delete("/:id", async (c) => {
      const session = await requireActor();
      if (session === null) {
        return c.json({ error: "Sign in to remove this file." }, 401, NO_STORE);
      }

      const id = c.req.param("id");
      const request = c.req.raw;
      const result = await invoke(mediaDelete, capabilityContext(session, request.headers), { id });

      if (!result.ok) {
        const reply = refusalHttp(result);
        return c.json(reply.body, reply.status, NO_STORE);
      }

      return new Response(null, { status: 204 });
    });
}
