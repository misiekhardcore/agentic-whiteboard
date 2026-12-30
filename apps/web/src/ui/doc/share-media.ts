const MEDIA_PREFIX = "/api/media/";

export function shareMediaUrl(shareToken: string, src: string): string {
  if (!src.startsWith(MEDIA_PREFIX)) return src;

  const id = src.slice(MEDIA_PREFIX.length);
  if (id.length === 0) return src;

  return `/api/share/${encodeURIComponent(shareToken)}/media/${encodeURIComponent(id)}`;
}
