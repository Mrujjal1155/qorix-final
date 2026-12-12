import { afterAll, beforeEach, expect, mock, test } from "bun:test";

type UploadHandler = (input: { request: Request }) => Promise<Response>;
let uploadHandler: UploadHandler | undefined;
let admin = true;
const uploads: string[] = [];
const originalPublic = process.env["SUPABASE_PUBLIC_URL"];
const originalInternal = process.env["SUPABASE_URL"];
const originalKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
mock.module("@tanstack/react-router", () => ({ createFileRoute: () => (config: { server: { handlers: { POST: UploadHandler } } }) => {
  uploadHandler = config.server.handlers.POST; return config;
} }));
mock.module("@tanstack/react-start", () => ({ createServerFn: () => {
  const chain = { middleware: () => chain, inputValidator: () => chain, handler: (handler: unknown) => handler };
  return chain;
} }));
mock.module("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
mock.module("@supabase/supabase-js", () => ({ createClient: () => ({
  auth: { getClaims: async () => ({ data: { claims: { sub: "admin-test" } }, error: null }) },
  rpc: async () => ({ data: admin, error: null }),
}) }));
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { storage: {
  listBuckets: async () => ({ data: [{ name: "public-images" }] }),
  from: () => ({
    upload: async (path: string) => { uploads.push(path); return { error: null }; },
    getPublicUrl: () => { throw new Error("Internal Docker client URL must never be used"); },
  }),
} } }));
await import("../../src/routes/api/admin/image-upload");
const { uploadImage } = await import("../../src/lib/admin.functions");
const { publicImageUrl } = await import("../../src/lib/public-storage-url.server");
beforeEach(() => {
  uploads.length = 0; admin = true;
  process.env["SUPABASE_PUBLIC_URL"] = "https://api.qorixlab.com";
  process.env["SUPABASE_URL"] = "http://kong:8000";
  process.env["SUPABASE_PUBLISHABLE_KEY"] = "test-public-key";
});
afterAll(() => {
  for (const [key, value] of [["SUPABASE_PUBLIC_URL", originalPublic], ["SUPABASE_URL", originalInternal], ["SUPABASE_PUBLISHABLE_KEY", originalKey]]) {
    if (!key) continue;
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
async function postImage() {
  if (!uploadHandler) throw new Error("Missing upload handler");
  const form = new FormData(); form.set("image", new File([new Uint8Array([1, 2])], "product.png", { type: "image/png" }));
  return uploadHandler({ request: new Request("https://qorixlab.com/api/admin/image-upload", {
    method: "POST", headers: { authorization: "Bearer test-session" }, body: form,
  }) });
}
test("admin multipart image upload returns the public API URL despite the internal storage client", async () => {
  const response = await postImage();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ url: `https://api.qorixlab.com/storage/v1/object/public/public-images/${uploads[0]}` });
  expect(uploads).toHaveLength(1);
});
test("admin uploadImage function returns the same public API URL", async () => {
  const handler = uploadImage as unknown as (input: { data: { filename: string; base64: string; contentType: string }; context: unknown }) => Promise<{ url: string }>;
  const result = await handler({ data: { filename: "product.png", base64: "AQI=", contentType: "image/png" },
    context: { userId: "admin-test", supabase: { rpc: async () => ({ data: true }) } } });
  expect(result.url).toBe(`https://api.qorixlab.com/storage/v1/object/public/public-images/${uploads[0]}`);
  expect(uploads).toHaveLength(1);
});
test("non-admin upload remains forbidden and stores nothing", async () => {
  admin = false;
  expect((await postImage()).status).toBe(403);
  expect(uploads).toHaveLength(0);
});
test("invalid public URL fails before uploading rather than returning an internal URL", async () => {
  process.env["SUPABASE_PUBLIC_URL"] = "http://kong:8000";
  expect((await postImage()).status).toBe(500);
  expect(uploads).toHaveLength(0);
});
test("legacy public Supabase configuration still generates the original public URL", () => {
  process.env["SUPABASE_PUBLIC_URL"] = "https://old-project.supabase.co";
  expect(publicImageUrl("public-images", "existing.png")).toBe("https://old-project.supabase.co/storage/v1/object/public/public-images/existing.png");
});