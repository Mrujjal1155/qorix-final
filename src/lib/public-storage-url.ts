/** Public storage origins must never come from a privileged/internal client. */
export function publicStorageOrigin(raw: string | undefined): string {
  if (!raw) throw new Error("Public image storage is not configured");
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.port ||
      !url.hostname.includes(".") || url.hostname.endsWith(".local") || url.hostname.endsWith(".internal") ||
      url.hostname.endsWith(".localhost") || /^[\d.]+$/.test(url.hostname)) {
    throw new Error("Public image storage requires a public HTTPS URL");
  }
  return url.origin;
}

export function publicStorageObjectUrl(origin: string, bucket: string, path: string): string {
  return `${publicStorageOrigin(origin)}/storage/v1/object/public/${encodeURIComponent(bucket)}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** Retain historic hosted artwork while accepting the self-hosted public API. */
export function trustedArtworkOrigin(url: URL, configured?: string): boolean {
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.port) return false;
  if (url.hostname === "api.qorixlab.com" || url.hostname.endsWith(".supabase.co")) return true;
  try { return Boolean(configured) && url.origin === publicStorageOrigin(configured); }
  catch { return false; }
}