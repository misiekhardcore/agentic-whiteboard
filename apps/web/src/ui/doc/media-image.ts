import { mergeAttributes, Node } from "@tiptap/core";

export type MediaImageState = "uploading" | "ready" | "refused";

export type MediaImageAttributes = {
  blockId: string | null;
  uploadId: string | null;
  mediaId: string | null;
  src: string | null;
  alt: string;
  state: MediaImageState;
  message: string;
};

export const MISSING_IMAGE_TEXT = "This image is no longer available.";

function textOf(attributes: Record<string, unknown>): string {
  return typeof attributes.alt === "string" && attributes.alt.length > 0 ? attributes.alt : "Image";
}

export function mediaImageDom(attributes: MediaImageAttributes): HTMLElement {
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
  image.src = attributes.src ?? "";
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

export const MediaImage = Node.create({
  name: "mediaImage",
  group: "block",
  atom: true,
  draggable: true,
  isolating: true,

  addAttributes() {
    return {
      blockId: { default: null },
      uploadId: { default: null },
      mediaId: { default: null },
      src: { default: null },
      alt: { default: "Image" },
      state: { default: "ready" },
      message: { default: "" },
    };
  },

  parseHTML() {
    return [{ tag: "img[data-media-id]" }];
  },

  renderHTML({ HTMLAttributes }) {
    const attributes = HTMLAttributes as MediaImageAttributes;

    return [
      "img",
      mergeAttributes(HTMLAttributes, {
        src: attributes.src,
        alt: attributes.alt,
        "data-media-id": attributes.mediaId,
      }),
    ];
  },

  addNodeView() {
    return ({ node }) => {
      const host = document.createElement("div");
      host.className = "doc-image-host";

      const render = (attributes: MediaImageAttributes): void => {
        host.replaceChildren(mediaImageDom(attributes));
      };

      render(node.attrs as MediaImageAttributes);

      return {
        dom: host,
        update(updated) {
          if (updated.type.name !== node.type.name) return false;
          render(updated.attrs as MediaImageAttributes);
          return true;
        },
      };
    };
  },
});

export const MEDIA_IMAGE_NODE = "mediaImage";
