import { beforeAll, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { readdir, readFile } from "node:fs/promises";

// Runs the real migration that puts the admin 2-step rule inside has_role.
const ADMIN = "00000000-0000-0000-0000-0000000000a1";
const PLAIN = "00000000-0000-0000-0000-0000000000a2";
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE SCHEMA auth; CREATE SCHEMA private;
    CREATE TYPE public.app_role AS ENUM ('admin','moderator','user');
    CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
    CREATE TABLE auth.mfa_factors (id uuid DEFAULT gen_random_uuid(), user_id uuid, status text);
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    INSERT INTO public.user_roles VALUES ('${ADMIN}','admin'), ('${PLAIN}','user');
  `);
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  const file = (await readdir(dir)).find((f) => f.startsWith("20261210155047_"));
  await db.exec(await readFile(new URL(file!, dir), "utf8"));
});

async function isAdmin(claims: Record<string, string> | null, user = ADMIN) {
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [claims ? JSON.stringify(claims) : ""]);
  const { rows } = await db.query<{ ok: boolean }>("SELECT private.has_role($1, 'admin') AS ok", [user]);
  return rows[0]!.ok;
}
const session = (aal: string) => ({ role: "authenticated", sub: ADMIN, aal });

test("without 2-step enrolled, the password session keeps admin access", async () => {
  expect(await isAdmin(session("aal1"))).toBe(true);
  expect(await isAdmin(session("aal1"), PLAIN)).toBe(false);
});

test("an unfinished (unverified) setup does not lock the admin out", async () => {
  await db.query("INSERT INTO auth.mfa_factors(user_id,status) VALUES ($1,'unverified')", [ADMIN]);
  expect(await isAdmin(session("aal1"))).toBe(true);
});

test("with 2-step enabled, a password-only session is not an admin anywhere", async () => {
  await db.query("INSERT INTO auth.mfa_factors(user_id,status) VALUES ($1,'verified')", [ADMIN]);
  expect(await isAdmin(session("aal1"))).toBe(false);
  expect(await isAdmin({ role: "authenticated", sub: ADMIN })).toBe(false);
  expect(await isAdmin({ role: "anon" })).toBe(false);
});

test("after the authenticator code the same admin is allowed", async () => {
  expect(await isAdmin(session("aal2"))).toBe(true);
});

test("internal callers without a user session are unaffected", async () => {
  expect(await isAdmin({ role: "service_role" })).toBe(true);
  expect(await isAdmin(null)).toBe(true);
});
