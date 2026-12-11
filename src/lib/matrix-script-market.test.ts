import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixtures = process.env.MATRIX_SCRIPT_TEST_PACKAGES;
const account = "123456789012345678";
const staff = "123456789012345679";
const credential = "A".repeat(43);
const authorization = "Bearer " + credential;
const origin = "https://preview.matrix.invalid";
const header = { Authorization: authorization, "X-Matrix-Launcher": "0.0.1", "X-Matrix-SDK": "matrix-script-sdk-1" };
const state = vi.hoisted(() => ({ admin: false, objects: new Map<string, Uint8Array>() }));
let db: PGlite;

vi.mock("@neondatabase/serverless", () => ({
  neon: () => Object.assign(
    (parts: TemplateStringsArray, ...params: unknown[]) =>
      db.query(parts.reduce((sql, part, index) => sql + (index ? "$" + index : "") + part, ""), params).then(r => r.rows),
    { query: (sql: string, params?: unknown[]) => db.query(sql, params).then(r => r.rows) }),
}));
vi.mock("@vercel/blob", () => ({
  put: async (key: string, bytes: Uint8Array) => { state.objects.set(key, bytes); },
  get: async (key: string) => {
    const bytes = state.objects.get(key);
    return bytes ? { statusCode: 200, stream: new Response(new Uint8Array(bytes)).body } : null;
  },
}));
vi.mock("@/lib/auth", () => ({
  requireAdmin: async () => {
    if (!state.admin) throw new Response(null, { status: 403 });
    return { discordId: staff };
  },
}));

import { POST } from "@/app/api/admin/matrix-scripts/route";
import { serveMarket } from "@/lib/matrix-script-market";

function staffRequest(body: FormData, customOrigin = origin) {
  return POST(new Request(origin + "/api/admin/matrix-scripts", {
    method: "POST", headers: { Origin: customOrigin }, body,
  }));
}

function change(action: string, script: string, fields: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries({ action, script, ...fields })) form.set(name, value);
  return staffRequest(form);
}

function request(operation: string[], nonce?: string) {
  return serveMarket(new Request(origin + "/api/matrix/scripts/" + operation.join("/"), {
    method: nonce ? "POST" : "GET", headers: header, body: nonce,
  }), operation);
}

describe.skipIf(!fixtures)("matrix script releases with the built Mining and Woodcutting JARs", () => {
  beforeAll(async () => {
    const path = fixtures!;
    vi.stubEnv("DATABASE_URL", "postgresql://preview.invalid/db");
    vi.stubEnv("MATRIX_PACKAGE_READ_WRITE_TOKEN", "vercel_blob_rw_storage_test");
    vi.stubEnv("MATRIX_SCRIPT_PACKAGE_NAMESPACE", "preview-fixture");
    vi.stubEnv("MATRIX_SCRIPT_PUBLISHER_PUBLIC_KEY",
      (await readFile(resolve(path, "test-publisher/script-publisher-public.txt"), "utf8")).trim());
    vi.stubEnv("MATRIX_AUTH_ORIGIN", origin);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", origin);
    vi.stubEnv("MATRIX_DISCORD_CLIENT_ID", staff);
    vi.stubEnv("MATRIX_DISCORD_CLIENT_SECRET", "placeholder-for-test");
    vi.stubEnv("MATRIX_DISCORD_ALLOWED_USER_ID", account);
    db = new PGlite();
    await db.exec(await readFile("scripts/matrix-auth.sql", "utf8"));
    await db.exec(await readFile("scripts/matrix-scripts.sql", "utf8"));
    await db.query("INSERT INTO matrix_auth.sessions (token_hash, discord_id) VALUES ($1, $2)",
      [createHash("sha256").update(credential).digest("base64url"), account]);
  }, 15_000);

  afterAll(async () => {
    await db?.close();
    vi.unstubAllEnvs();
  });

  for (const script of ["mining", "woodcutting"]) {
    it(`uploads, publishes and independently authorizes ${script}`, async () => {
      const path = resolve(fixtures!, "upload-" + script);
      const manifest = await readFile(resolve(path, "manifest.txt"));
      const digest = createHash("sha256").update(manifest).digest("hex");
      const jar = await readFile(resolve(path, `matrix-${script}-script.jar`));
      const signature = await readFile(resolve(path, "signature.txt"));
      const upload = (bytes: Buffer) => {
        const form = new FormData();
        form.set("action", "upload");
        form.set("jar", new Blob([new Uint8Array(bytes)]), "script.jar");
        form.set("manifest", new Blob([new Uint8Array(manifest)]), "manifest.txt");
        form.set("signature", new Blob([new Uint8Array(signature)]), "signature.txt");
        return form;
      };
      state.admin = false;
      expect((await staffRequest(upload(jar))).status).toBe(403);
      state.admin = true;
      expect((await staffRequest(upload(jar), "https://elsewhere.invalid")).status).toBe(403);
      const corrupt = Buffer.from(jar);
      corrupt[100] ^= 1;
      expect((await staffRequest(upload(corrupt))).status).toBe(400);
      const uploaded = await staffRequest(upload(jar));
      if (uploaded.status !== 303) throw new Error(await uploaded.text());
      expect((await staffRequest(upload(jar))).status).toBe(303);
      expect((await request(["offer", script])).status).toBe(403);
      expect((await change("publish", script, {version: "0.0.1"})).status).toBe(303);
      expect((await request(["offer", script])).status).toBe(403);
      expect((await change("grant", script, {account, expires: "2001-01-01"})).status).toBe(400);
      expect((await change("grant", script, {account, expires: ""})).status).toBe(303);
      expect((await request(["offer", script])).status).toBe(200);
      const packageResponse = await request(["download", script, "0.0.1", digest]);
      expect(Buffer.from(await packageResponse.arrayBuffer())).toEqual(jar);
      const nonce = "b".repeat(64);
      const start = await request(["start", script, "0.0.1", digest], nonce);
      expect(start.headers.get("cache-control")).toBe("private, no-store");
      expect((await start.text()).split("\n").slice(1, 6)).toEqual([nonce, account, script, "0.0.1", digest]);
      expect((await request(["start", script, "0.0.1", "b".repeat(64)], nonce)).status).toBe(409);
      expect((await change("revoke", script, {account})).status).toBe(303);
      expect((await request(["start", script, "0.0.1", digest], nonce)).status).toBe(403);
      expect((await request(["download", script, "0.0.1", digest])).status).toBe(403);
      expect((await change("withdraw", script, {version: "0.0.1"})).status).toBe(303);
      const audit = await db.query("SELECT action FROM matrix_scripts.audit WHERE script_id = $1 ORDER BY id", [script]);
      expect(audit.rows).toEqual(["upload", "publish", "grant", "revoke", "withdraw"].map(action => ({action})));
    });
  }
});
