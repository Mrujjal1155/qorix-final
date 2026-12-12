import { publicStorageOrigin, publicStorageObjectUrl } from "@/lib/public-storage-url";

export function publicImageUrl(bucket: string, path: string): string {
  // VITE is the public build-time fallback for older hosted environments; never SB_URL/SUPABASE_URL.
  const origin = publicStorageOrigin(process.env["SUPABASE_PUBLIC_URL"] || import.meta.env?.["VITE_SUPABASE_URL"]);
  return publicStorageObjectUrl(origin, bucket, path);
}