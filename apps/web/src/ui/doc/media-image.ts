import { mergeAttributes, Node } from "@tiptap/core";

import { workspaceMediaUrl } from "@/src/ui/content/access";

export type MediaImageState = "uploading" | "ready" | "refused";

export type MediaImageAttributes = {
  blockId: string | null;
  uploadId: string | null;
  mediaId: string | null;
  alt: string;
  state: MediaImageState;
  message: string;
};

export const MISSING_IMAGE_TEXT = "This image is no longer available.";

function textOf(attributes: Record<string, unknown>): string {
  return typeof attributes.alt === "string" && attributes.alt.length > 0 ? attributes.alt : "Image";
}

function attributesOf(value: Record<string, unknown>): MediaImageAttributes {
  const state =
    value.state === "uploading" || value.state === "refused" || value.state === "ready"
      ? value.state
      : "ready";

  return {
    blockId: typeof value.blockId === "string" ? value.blockId : null,
    uploadId: typeof value.uploadId === "string" ? value.uploadId : null,
    mediaId: typeof value.mediaId === "string" ? value.mediaId : null,
    alt: typeof value.alt === "string" ? value.alt : "Image",
    state,
    message: typeof value.message === "string" ? value.message : "",
  };
}

export function mediaImageDom(attributes: MediaImageAttributes, src: string | null): HTMLElement {
  const figure = document.createElement("figure");
  figure.className = "doc-image";
  figure.dataset.mediaId = attributes.mediaId ?? "";
  figure.dataset.blockId = attributes.blockId ?? "";

  if (attributes.state === "uploading") {
    const status = document.createElement("p");
    status.className = "doc-image-status";
    status.setAttribute("role", "status");
    status.textContent = `Uploading ${textOf(attributes)}…`;
    figure.append(status);
    return figure;
  }

  if (attributes.state === "refused") {
    const refused = document.createElement("p");
    refused.className = "doc-image-placeholder";
    refused.textContent = attributes.message;
    figure.append(refused);
    return figure;
  }

  const image = document.createElement("img");
  image.src = src ?? "";
  image.alt = textOf(attributes);
  image.loading = "lazy";
  image.dataset.mediaId = attributes.mediaId ?? "";

  const missing = document.createElement("p");
  missing.className = "doc-image-placeholder";
  missing.textContent = MISSING_IMAGE_TEXT;
  missing.hidden = true;

  image.addEventListener("error", () => {
    image.hidden = true;
    missing.hidden = false;
  });

  figure.append(image, missing);
  return figure;
}

export type MediaImageOptions = {
  mediaUrl: (mediaId: string) => string;
};

export const MediaImage = Node.create<MediaImageOptions>({
  name: "mediaImage",
  group: "block",
  atom: true,
  draggable: true,
  isolating: true,

  addOptions() {
    return { mediaUrl: workspaceMediaUrl };
  },

  addAttributes() {
    return {
      blockId: { default: null },
      uploadId: { default: null },
      mediaId: { default: null },
      alt: { default: "Image" },
      state: { default: "ready" },
      message: { default: "" },
    };
  },

  parseHTML() {
    return [{ tag: "img[data-media-id]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const attributes = attributesOf(HTMLAttributes);
    const src = attributes.mediaId === null ? null : this.options.mediaUrl(attributes.mediaId);

    return [
      "img",
      mergeAttributes(HTMLAttributes, {
        src,
        alt: attributes.alt,
        "data-media-id": attributes.mediaId,
      }),
    ];
  },

  addNodeView() {
    return ({ node }) => {
      const host = document.createElement("div");
      host.className = "doc-image-host";

      const mediaUrl = this.options.mediaUrl;
      const render = (attributes: MediaImageAttributes): void => {
        const src = attributes.mediaId === null ? null : mediaUrl(attributes.mediaId);
        host.replaceChildren(mediaImageDom(attributes, src));
      };

      render(attributesOf(node.attrs));

      return {
        dom: host,
        update(updated) {
          if (updated.type.name !== node.type.name) return false;
          render(attributesOf(updated.attrs));
          return true;
        },
      };
    };
  },
});

export const MEDIA_IMAGE_NODE = "mediaImage";
