import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const fixtures = process.env.MATRIX_SCRIPT_TEST_PACKAGES;
const wintertodtJar = process.env.MATRIX_WINTERTODT_TEST_JAR;
const motherlodeJar = process.env.MATRIX_MOTHERLODE_TEST_JAR;
const account = "123456789012345678";
const staff = "123456789012345679";
const credential = "A".repeat(43);
const authorization = "Bearer " + credential;
const origin = "https://preview.matrix.invalid";
const header = { Authorization: authorization, "X-Matrix-Launcher": "0.1.326", "X-Matrix-SDK": "matrix-script-sdk-1" };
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
import { GET as artworkGET } from "@/app/matrix-script-art/[file]/route";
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

function request(operation: string[], nonce?: string, headers = header) {
  return serveMarket(new Request(origin + "/api/matrix/scripts/" + operation.join("/"), {
    method: nonce ? "POST" : "GET", headers, body: nonce,
  }), operation);
}

function catalogueRequest(accept: string) {
  return serveMarket(new Request(origin + "/api/matrix/scripts/catalog", {
    headers: { ...header, Accept: accept },
  }), ["catalog"]);
}

it("upgrades the script catalogue through Builder and preserves the existing release and grant", async () => {
  const registry = new PGlite();
  try {
    await registry.exec(await readFile("scripts/matrix-scripts.sql", "utf8"));
    await registry.exec(`
      ALTER TABLE matrix_scripts.listings DROP COLUMN artwork_digest;
      DROP TABLE matrix_scripts.candidate_grants;
      DELETE FROM matrix_scripts.listings WHERE id IN ('account-builder', 'motherlode-mine', 'thieving', 'wintertodt');
      ALTER TABLE matrix_scripts.listings DROP COLUMN development_version;
      ALTER TABLE matrix_scripts.grants DROP COLUMN tester;
      ALTER TABLE matrix_scripts.listings
        DROP CONSTRAINT listings_id_check,
        ADD CONSTRAINT listings_id_check CHECK (id IN ('mining', 'woodcutting'));
      INSERT INTO matrix_scripts.releases (script_id, version, digest, manifest_digest, manifest, signature)
        VALUES ('mining', '0.0.3', 'fixture', 'fixture', 'fixture', 'fixture');
      UPDATE matrix_scripts.listings SET published_version = '0.0.3' WHERE id = 'mining';
      INSERT INTO matrix_scripts.grants (account_id, script_id) VALUES ('123456789012345678', 'mining');
    `);
    const upgrade = await readFile("scripts/matrix-scripts-motherlode.sql", "utf8");
    await registry.exec(upgrade);
    await registry.exec(upgrade);
    const quests = await readFile("scripts/matrix-scripts-quests.sql", "utf8");
    await registry.exec(quests);
    await registry.exec(quests);
    const thieving = await readFile("scripts/matrix-scripts-thieving.sql", "utf8");
    await registry.exec(thieving);
    await registry.exec(thieving);
    const wintertodt = await readFile("scripts/matrix-scripts-wintertodt.sql", "utf8");
    await registry.exec(wintertodt);
    await registry.exec(wintertodt);
    const builder = await readFile("scripts/matrix-scripts-builder.sql", "utf8");
    await registry.exec(builder);
    await registry.exec(builder);
    const artwork = await readFile("scripts/matrix-script-artwork.sql", "utf8");
    await registry.exec(artwork);
    await registry.exec(artwork);
    const listings = await registry.query("SELECT id, published_version FROM matrix_scripts.listings ORDER BY id");
    expect(listings.rows).toEqual([
      { id: "account-builder", published_version: null },
      { id: "mining", published_version: "0.0.3" },
      { id: "motherlode-mine", published_version: null },
      { id: "thieving", published_version: null },
      { id: "wintertodt", published_version: null },
      { id: "woodcutting", published_version: null },
    ]);
    const releases = await registry.query("SELECT script_id, version FROM matrix_scripts.releases");
    expect(releases.rows).toEqual([{ script_id: "mining", version: "0.0.3" }]);
    const grants = await registry.query("SELECT account_id, script_id FROM matrix_scripts.grants");
    expect(grants.rows).toEqual([{ account_id: account, script_id: "mining" }]);
    await expect(registry.query("INSERT INTO matrix_scripts.listings (id) VALUES ('unknown-script')"))
      .rejects.toMatchObject({ code: "23514" });
  } finally {
    await registry.close();
  }
}, 15_000);

async function releaseFixture(script: string) {
  if (script === "motherlode-mine" || script === "wintertodt") {
    const jar = await readFile(script === "wintertodt" ? wintertodtJar! : motherlodeJar!);
    const digest = createHash("sha256").update(jar).digest("hex");
    const manifest = Buffer.from([
      "MATRIX-SCRIPT-PACKAGE-1", "keyId=matrix-script-1", "script=" + script, "version=0.0.1",
      "size=" + jar.length, "sha256=" + digest, script === "wintertodt" ? "entry=example.matrix.WintertodtScript" : "entry=example.matrix.MotherlodeMineScript",
      "java=24", "launcher=0.0.1", "sdk=matrix-script-sdk-1", "",
    ].join("\n"), "utf8");
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    vi.stubEnv("MATRIX_SCRIPT_PUBLISHER_PUBLIC_KEY", publicKey.export({ type: "spki", format: "der" }).toString("base64"));
    return { jar, manifest, signature: Buffer.from(sign(null, manifest, privateKey).toString("base64")) };
  }
  const path = resolve(fixtures!, "upload-" + script);
  const manifest = await readFile(resolve(path, "manifest.txt"));
  const jar = await readFile(resolve(path, `matrix-${script}-script.jar`));
  const signature = await readFile(resolve(path, "signature.txt"));
  return { jar, manifest, signature };
}

describe("Matrix desktop script service", () => {
  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://preview.invalid/db");
    vi.stubEnv("MATRIX_SCRIPT_STORAGE", "blob");
    vi.stubEnv("MATRIX_PACKAGE_READ_WRITE_TOKEN", "vercel_blob_rw_storage_test");
    vi.stubEnv("MATRIX_SCRIPT_PACKAGE_NAMESPACE", "preview-fixture");
    vi.stubEnv("MATRIX_SCRIPT_PUBLISHER_PUBLIC_KEY", fixtures
      ? (await readFile(resolve(fixtures, "test-publisher/script-publisher-public.txt"), "utf8")).trim()
      : "unused-catalogue-fixture-key");
    vi.stubEnv("MATRIX_AUTH_ORIGIN", origin);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", origin);
    vi.stubEnv("MATRIX_DISCORD_CLIENT_ID", staff);
    vi.stubEnv("MATRIX_DISCORD_CLIENT_SECRET", "placeholder-for-test");
    vi.stubEnv("MATRIX_DISCORD_ALLOWED_USER_ID", account);
    db = new PGlite();
    await db.exec(await readFile("scripts/matrix-auth.sql", "utf8"));
    await db.exec(await readFile("scripts/matrix-scripts.sql", "utf8"));
    const statisticsMigration = await readFile("scripts/matrix-script-statistics.sql", "utf8");
    await db.exec(statisticsMigration);
    await db.exec(statisticsMigration);
    await db.query("INSERT INTO matrix_auth.sessions (token_hash, discord_id) VALUES ($1, $2)",
      [createHash("sha256").update(credential).digest("base64url"), account]);
  }, 15_000);

  afterAll(async () => {
    await db?.close();
    vi.unstubAllEnvs();
  });

  it("returns published scripts and optional artwork even without an account grant", async () => {
    await db.exec(`
      INSERT INTO matrix_scripts.releases (script_id, version, digest, manifest_digest, manifest, signature)
      VALUES ('mining', '0.0.1', 'fixture', 'fixture', 'fixture', 'fixture');
      UPDATE matrix_scripts.listings SET published_version = '0.0.1' WHERE id = 'mining';
    `);
    try {
      expect(await (await catalogueRequest("application/json")).json()).toEqual([
        { script: "mining", version: "0.0.1", available: false, image: "/matrix-script-art/mining.png" },
      ]);
      expect(await (await catalogueRequest("text/plain")).text())
        .toBe("MATRIX-SCRIPT-CATALOG-1\nmining\t0.0.1\tfalse\ttrue\n");
    } finally {
      await db.exec(`
        UPDATE matrix_scripts.listings SET published_version = NULL WHERE id = 'mining';
        DELETE FROM matrix_scripts.releases WHERE script_id = 'mining' AND version = '0.0.1';
      `);
    }
  });

  it("serves only verified cover PNGs through the launcher path using the private R2 package store", async () => {
    const script = "account-builder";
    const get = (file = script + ".png") => artworkGET(new Request(origin + "/matrix-script-art/" + file),
      { params: Promise.resolve({ file }) });
    const form = new FormData();
    form.set("action", "set-artwork");
    form.set("script", script);
    const source = await readFile("public/matrix-script-defaults/mining.png");
    form.set("artwork", new File([new Uint8Array(source)], "cover.png"));
    const client: { send(command: GetObjectCommand | PutObjectCommand): Promise<unknown> } = S3Client.prototype;
    const send = vi.spyOn(client, "send").mockRejectedValue(new Error("Unexpected storage request"));
    try {
      vi.stubEnv("MATRIX_SCRIPT_STORAGE", "r2");
      vi.stubEnv("MATRIX_R2_ACCOUNT_ID", "e".repeat(32));
      vi.stubEnv("MATRIX_R2_PACKAGES_ACCESS_KEY_ID", "fixture");
      vi.stubEnv("MATRIX_R2_PACKAGES_SECRET_ACCESS_KEY", "fixture");
      await db.exec(`
        INSERT INTO matrix_scripts.releases (script_id, version, digest, manifest_digest, manifest, signature)
          VALUES ('account-builder','0.0.1','x','x','x','x'), ('account-builder','0.0.2','y','y','y','y');
        UPDATE matrix_scripts.listings SET published_version='0.0.1', development_version='0.0.2' WHERE id='account-builder';
        INSERT INTO matrix_scripts.candidate_grants (script_id, version, account_id)
          VALUES ('account-builder','0.0.2','123456789012345678');
      `);
      state.admin = false;
      expect((await staffRequest(form)).status).toBe(403);
      state.admin = true;
      expect((await staffRequest(form, "https://other.invalid")).status).toBe(403);
      expect((await get("quest-81.png")).status).toBe(404);
      expect((await get("../script.jar")).status).toBe(404);
      expect(Buffer.from(await (await get("mining.png")).arrayBuffer())).toEqual(source);
      expect(send).not.toHaveBeenCalled();
      send.mockResolvedValueOnce({});
      expect((await staffRequest(form)).status).toBe(303);
      const put = send.mock.calls[0][0] as PutObjectCommand;
      expect(put).toBeInstanceOf(PutObjectCommand);
      const png = Buffer.from(put.input.Body as Uint8Array);
      const hash = createHash("sha256").update(png).digest("hex");
      expect(put.input).toMatchObject({ Bucket: "matrix-packages", IfNoneMatch: "*",
        Key: "matrix/script-market/preview-fixture/account-builder/artwork/" + hash + ".png" });
      expect(png.length).toBeLessThanOrEqual(250_000);
      expect(png.subarray(0, 16).toString("hex")).toBe("89504e470d0a1a0a0000000d49484452");
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([720, 320]);
      const read = (bytes: Buffer) => ({ Body: { transformToWebStream: () => new Response(new Uint8Array(bytes)).body } });
      send.mockResolvedValueOnce(read(png));
      const response = await get();
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("image/png");
      expect(Buffer.from(await response.arrayBuffer())).toEqual(png);
      expect(send.mock.calls[1][0]).toBeInstanceOf(GetObjectCommand);
      expect(send.mock.calls[1][0].input.Key).toBe(put.input.Key);
      send.mockResolvedValueOnce(read(Buffer.from("bad bytes")));
      expect((await get()).status).toBe(503);
      expect(await (await catalogueRequest("text/plain")).text()).toContain("account-builder\t0.0.1\tfalse\ttrue");
      const candidate = await serveMarket(new Request(origin + "/api/matrix/scripts/candidate/catalog",
        { headers: { ...header, Accept: "text/plain" } }), ["candidate", "catalog"]);
      expect(await candidate.text()).toContain("account-builder\t0.0.2\ttrue\ttrue");
      form.set("artwork", new File(["<svg/>"], "fake.png", { type: "image/png" }));
      expect((await staffRequest(form)).status).toBe(400);
      expect((await change("set-artwork", "quest-81", {})).status).toBe(400);
      expect((await change("reset-artwork", script, {})).status).toBe(303);
      expect((await get()).status).toBe(404);
      expect(await (await catalogueRequest("text/plain")).text()).toContain("account-builder\t0.0.1\tfalse\tfalse");
    } finally {
      send.mockRestore();
      state.admin = false;
      vi.stubEnv("MATRIX_SCRIPT_STORAGE", "blob");
      await db.exec(`
        DELETE FROM matrix_scripts.candidate_grants WHERE script_id='account-builder';
        UPDATE matrix_scripts.listings SET published_version=NULL, development_version=NULL, artwork_digest=NULL WHERE id='account-builder';
        DELETE FROM matrix_scripts.releases WHERE script_id='account-builder';
        DELETE FROM matrix_scripts.audit WHERE action IN ('set-artwork','reset-artwork');
      `);
    }
  });

  it("authenticates statistics, deduplicates retries and separates account totals", async () => {
    expect((await serveMarket(new Request(origin + "/api/matrix/scripts/statistics"), ["statistics"])).status).toBe(401);
    expect((await request(["statistics"], "bogus")).status).toBe(400);
    expect((await request(["statistics"], "a".repeat(129))).status).toBe(400);
    expect(await (await request(["statistics"])).text()).toBe("MATRIX-RUN-TOTALS-1\n0\n0\n0\n0\n");
    const event = "01ac0ad9-4370-49fa-8f68-1fe20ada02f6\n63\n150\n";
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await (await request(["statistics"], event)).text()).toBe("MATRIX-RUN-SAVED-1\n");
    }
    await db.query(`INSERT INTO matrix_scripts.run_statistics (account_id, run_id, active_seconds, xp)
      VALUES ($1, $2, 36, 40)`, [staff, "01ac0ad9-4370-49fa-8f68-1fe20ada02f6"]);
    expect(await (await request(["statistics"])).text()).toBe("MATRIX-RUN-TOTALS-1\n63\n150\n99\n190\n");
  });

  it("keeps customers on the published quest during development and drops expired grants", async () => {
    state.admin = true;
    const script = "quest-0";
    const list = async () => (await request(["catalog", "quests"])).text();
    const empty = "MATRIX-QUEST-CATALOG-1\n";
    await db.exec(`
      INSERT INTO matrix_scripts.listings(id) VALUES ('quest-0');
      INSERT INTO matrix_scripts.releases(script_id, version, digest, manifest_digest, manifest, signature)
        VALUES ('quest-0', '1.0.0', 'a', 'a', 'a', 'a'), ('quest-0', '1.1.0', 'b', 'b', 'b', 'b');
    `);
    expect((await change("publish", script, { version: "1.0.0" })).status).toBe(303);
    expect((await change("develop", script, { version: "1.1.0" })).status).toBe(303);
    expect(await list()).toBe(empty);
    expect((await change("grant", script, { account, expires: "" })).status).toBe(303);
    expect(await list()).toBe(empty + "quest-0\t1.0.0\tpublished\n");
    expect((await change("grant-test", script, { account, expires: "" })).status).toBe(303);
    expect(await list()).toBe(empty + "quest-0\t1.1.0\tdevelopment\n");
    expect((await change("end-development", script, { version: "1.1.0" })).status).toBe(303);
    expect(await list()).toBe(empty + "quest-0\t1.0.0\tpublished\n");
    await db.exec("UPDATE matrix_scripts.grants SET expires_at = now() - interval '1 minute' WHERE script_id = 'quest-0'");
    expect(await list()).toBe(empty);
    expect((await request(["offer", script])).status).toBe(403);
    expect((await change("grant-test", "mining", { account, expires: "" })).status).toBe(400);
  });

  it.skipIf(!fixtures || !process.env.MATRIX_QUEST_TEST_PACKAGES)("isolates quest releases, tester grants and start decisions", async () => {
    state.admin = true;
    const list = async () => (await request(["catalog", "quests"])).text();
    const empty = "MATRIX-QUEST-CATALOG-1\n";
    const version = "0.0.1";
    const first = "quest-17229";
    const second = "quest-17";
    for (const script of [first, second]) {
      const { jar, manifest, signature } = await releaseFixture(script);
      const form = new FormData();
      form.set("action", "upload");
      for (const [name, bytes] of Object.entries({ jar, manifest, signature }))
        form.set(name, new Blob([new Uint8Array(bytes)]), name);
      expect((await staffRequest(form)).status).toBe(303);
      expect((await change("grant", script, { account, expires: "" })).status).toBe(303);
    }
    expect(await list()).toBe(empty);
    expect((await change("develop", first, { version })).status).toBe(303);
    expect(await list()).toBe(empty);
    expect((await request(["offer", first])).status).toBe(403);
    expect((await change("grant-test", first, { account, expires: "" })).status).toBe(303);
    expect(await list()).toBe(empty + first + "\t0.0.1\tdevelopment\n");
    expect((await request(["offer", first])).status).toBe(200);
    expect((await change("publish", second, { version })).status).toBe(303);
    expect((await list()).split("\n")).toContain(second + "\t0.0.1\tpublished");
    expect(await (await request(["catalog"])).text()).not.toContain("quest-");
    expect((await change("publish", first, { version })).status).toBe(303);
    expect(await list()).not.toContain("development");
    const digest = createHash("sha256").update((await releaseFixture(first)).manifest).digest("hex");
    const start = () => request(["start", first, version, digest], "b".repeat(64));
    expect((await start()).status).toBe(200);
    expect((await request(["download", second, version, digest])).status).toBe(409);
    expect((await change("withdraw", first, { version })).status).toBe(303);
    expect((await start()).status).toBe(403);
    expect(await list()).toBe(empty + second + "\t0.0.1\tpublished\n");
    expect((await change("revoke", second, { account })).status).toBe(303);
    expect(await list()).toBe(empty);
  });

  it.skipIf(!fixtures)("preserves private R2 packages across a failed database write and rejects mismatches", async () => {
    const { jar, manifest, signature } = await releaseFixture("mining");
    const upload = () => {
      const form = new FormData();
      form.set("action", "upload");
      for (const [name, bytes] of Object.entries({ jar, manifest, signature }))
        form.set(name, new Blob([new Uint8Array(bytes)]), name);
      return staffRequest(form);
    };
    const dbCopy = await db.dumpDataDir();
    const previous = db;
    db = new PGlite({ loadDataDir: dbCopy });
    // Model the promise overload only. The SDK also declares a void callback overload.
    const client: { send(command: GetObjectCommand | PutObjectCommand): Promise<unknown> } = S3Client.prototype;
    const send = vi.spyOn(client, "send").mockRejectedValue(new Error("Unexpected storage request"));
    try {
      state.admin = true;
      vi.stubEnv("MATRIX_SCRIPT_STORAGE", "r2");
      vi.stubEnv("MATRIX_R2_ACCOUNT_ID", "e".repeat(32));
      vi.stubEnv("MATRIX_R2_PACKAGES_ACCESS_KEY_ID", "fixture");
      vi.stubEnv("MATRIX_R2_PACKAGES_SECRET_ACCESS_KEY", "fixture");
      const read = (body: Buffer) => ({ Body: { transformToWebStream: () => new Response(new Uint8Array(body)).body } });
      const conflict = new Error("PreconditionFailed");
      send.mockRejectedValueOnce(conflict).mockResolvedValueOnce(read(Buffer.alloc(jar.length)));
      expect((await upload()).status).toBe(400);
      send.mockRejectedValueOnce(conflict).mockResolvedValueOnce(read(jar));
      expect((await upload()).status).toBe(303);
      expect(send.mock.calls[0][0]).toBeInstanceOf(PutObjectCommand);
      expect(send.mock.calls[0][0].input).toMatchObject({
        Bucket: "matrix-packages", IfNoneMatch: "*", CacheControl: "private, no-store",
        Key: `matrix/script-market/preview-fixture/mining/0.0.1/${createHash("sha256").update(jar).digest("hex")}/script.jar`,
      });
      const path = ["download", "mining", "0.0.1", createHash("sha256").update(manifest).digest("hex")];
      expect((await change("publish", "mining", { version: "0.0.1" })).status).toBe(303);
      expect((await request(path)).status).toBe(403);
      expect(send).toHaveBeenCalledTimes(4);
      expect((await change("grant", "mining", { account, expires: "" })).status).toBe(303);
      send.mockResolvedValueOnce(read(jar)).mockRejectedValueOnce(new Error("Private bucket unavailable"));
      const result = await request(path);
      expect(result.headers.get("Cache-Control")).toBe("private, no-store");
      expect(Buffer.from(await result.arrayBuffer())).toEqual(jar);
      expect(send.mock.calls[4][0]).toBeInstanceOf(GetObjectCommand);
      expect((await request(path)).status).toBe(503);
      expect(send).toHaveBeenCalledTimes(6);
    } finally {
      send.mockRestore();
      vi.stubEnv("MATRIX_SCRIPT_STORAGE", "blob");
      await db.close();
      db = previous;
    }
  }, 15_000);

  for (const script of ["mining", "woodcutting", "thieving", "motherlode-mine", "wintertodt"]) {
    it.skipIf(script === "wintertodt" ? !wintertodtJar : !fixtures || script === "motherlode-mine" && !motherlodeJar)(`uploads, publishes and independently authorizes ${script}`, async () => {
      const { manifest, jar, signature } = await releaseFixture(script);
      const digest = createHash("sha256").update(manifest).digest("hex");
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
      expect(await (await request(["catalog"])).json()).toContainEqual(expect.objectContaining({ script, version: "0.0.1", available: true }));
      const packageResponse = await request(["download", script, "0.0.1", digest]);
      expect(Buffer.from(await packageResponse.arrayBuffer())).toEqual(jar);
      const nonce = "b".repeat(64);
      const start = await request(["start", script, "0.0.1", digest], nonce);
      expect(start.headers.get("cache-control")).toBe("private, no-store");
      expect((await start.text()).split("\n").slice(1, 6)).toEqual([nonce, account, script, "0.0.1", digest]);
      expect((await request(["start", script, "0.0.1", "b".repeat(64)], nonce)).status).toBe(409);
      expect((await change("revoke", script, {account})).status).toBe(303);
      expect(await (await request(["catalog"])).json()).toContainEqual(expect.objectContaining({ script, version: "0.0.1", available: false }));
      expect((await request(["start", script, "0.0.1", digest], nonce)).status).toBe(403);
      expect((await request(["download", script, "0.0.1", digest])).status).toBe(403);
      expect((await change("withdraw", script, {version: "0.0.1"})).status).toBe(303);
      const audit = await db.query("SELECT action FROM matrix_scripts.audit WHERE script_id = $1 ORDER BY id", [script]);
      expect(audit.rows).toEqual(["upload", "publish", "grant", "revoke", "withdraw"].map(action => ({action})));
    });
  }

  it("isolates version-specific candidates from stable access and quest testers", async () => {
    const script = "account-builder";
    const grant = { account, expires: "", version: "1.0.1" };
    const catalogue = async () => (await request(["candidate", "catalog"])).json();
    expect((await serveMarket(new Request(origin), ["candidate", "catalog"])).status).toBe(401);
    state.admin = true;
    await db.exec(`
      INSERT INTO matrix_scripts.releases (script_id, version, digest, manifest_digest, manifest, signature)
        SELECT 'account-builder', v, 'fixture', 'fixture', 'fixture', 'fixture'
        FROM (VALUES ('1.0.0'), ('1.0.1'), ('1.0.2')) versions(v);
    `);
    expect((await change("publish", script, { version: "1.0.0" })).status).toBe(303);
    expect((await change("grant", script, grant)).status).toBe(303);
    expect((await change("grant-candidate", script, grant)).status).toBe(400);
    expect((await change("develop", script, grant)).status).toBe(303);
    expect((await change("grant-test", script, grant)).status).toBe(400);
    expect((await change("grant-candidate", "wintertodt", grant)).status).toBe(400);
    expect((await request(["candidate", "offer", "quest-1"])).status).toBe(404);
    expect(await catalogue()).toEqual([]);
    expect((await request(["candidate", "offer", script])).status).toBe(403);
    expect((await change("grant-candidate", script, grant)).status).toBe(303);
    expect((await change("grant-candidate", script, { ...grant, account: staff })).status).toBe(303);
    expect((await change("revoke-candidate", script, grant)).status).toBe(303);
    expect(await catalogue()).toEqual([]);
    expect((await change("grant-candidate", script, grant)).status).toBe(303);
    expect(await catalogue()).toEqual([{ script, version: grant.version, available: true }]);
    expect(await (await request(["catalog"])).json()).toContainEqual({ script, version: "1.0.0", available: true });
    expect((await change("develop", script, { version: "1.0.2" })).status).toBe(303);
    expect(await catalogue()).toEqual([]);
    expect((await change("grant-candidate", script, grant)).status).toBe(400);
    expect((await change("revoke-candidate", script, grant)).status).toBe(303);
    expect(await (await request(["catalog"])).json()).toContainEqual({ script, version: "1.0.0", available: true });
    await change("revoke", script, grant);
    await change("withdraw", script, { version: "1.0.0" });
    await change("end-development", script, { version: "1.0.2" });
  });

  const packages = process.env.MATRIX_BUILDER_TEST_PACKAGES;
  it.skipIf(!packages)("delivers three signed candidates with independent access", async () => {
    vi.stubEnv("MATRIX_SCRIPT_PUBLISHER_PUBLIC_KEY", (await readFile(resolve(packages!, "publisher.txt"), "utf8")).trim());
    const version = "0.0.1";
    const grant = { account, expires: "", version };
    const headers = { ...header, "X-Matrix-Launcher": "0.1.341" };
    const nonce = "a".repeat(64);
    const call = (path: string[], body?: string) => request(["candidate", ...path], body, headers);
    const scripts = ["account-builder", "woodcutting", "mining"];
    const paths = new Map<string, string[]>();
    const jars = new Map<string, Buffer>();
    state.admin = true;
    for (const script of scripts) {
      const file = (name: string) => readFile(resolve(packages!, "upload-" + script, name));
      const manifest = await file("manifest.txt");
      const jar = await file("matrix-" + script + "-script.jar");
      const path = [script, version, createHash("sha256").update(manifest).digest("hex")];
      paths.set(script, path);
      jars.set(script, jar);
      const form = new FormData();
      form.set("action", "upload");
      form.set("manifest", new Blob([new Uint8Array(manifest)]), "manifest.txt");
      form.set("signature", new Blob([new Uint8Array(await file("signature.txt"))]), "signature.txt");
      form.set("jar", new Blob([new Uint8Array(jar.subarray(1))]), "script.jar");
      expect((await staffRequest(form)).status).toBe(400);
      form.set("jar", new Blob([new Uint8Array(jar)]), "script.jar");
      expect((await staffRequest(form)).status).toBe(303);
      expect((await change("develop", script, { version })).status).toBe(303);
      expect((await call(["offer", script])).status).toBe(403);
      expect((await change("grant-candidate", script, grant)).status).toBe(303);
      expect((await request(["candidate", "offer", script])).status).toBe(409);
      expect((await call(["offer", script])).status).toBe(200);
      expect((await request(["offer", script], undefined, headers)).status).toBe(403);
      expect(Buffer.from(await (await call(["download", ...path])).arrayBuffer()).equals(jar)).toBe(true);
      expect((await call(["start", script, version, "0".repeat(64)], nonce)).status).toBe(409);
      expect((await call(["start", ...path], nonce)).status).toBe(200);
      expect(await (await call(["catalog"])).json()).toHaveLength(paths.size);
    }
    if (process.env.MATRIX_BUILDER_JAVA) await checkPackagedClient(process.env.MATRIX_BUILDER_JAVA, packages!);
    expect((await change("revoke-candidate", "mining", grant)).status).toBe(303);
    await db.exec("UPDATE matrix_scripts.candidate_grants SET expires_at = now() WHERE script_id = 'woodcutting'");
    for (const script of scripts.slice(1)) {
      const path = paths.get(script)!;
      expect((await call(["download", ...path])).status).toBe(403);
      expect((await call(["start", ...path], nonce)).status).toBe(403);
    }
    expect((await call(["start", ...paths.get("account-builder")!], nonce)).status).toBe(200);
    for (const script of scripts) {
      expect((await change("publish", script, { version })).status).toBe(303);
      expect((await request(["offer", script], undefined, headers)).status).toBe(403);
      expect((await change("grant", script, grant)).status).toBe(303);
      const path = paths.get(script)!;
      const stable = await request(["download", ...path], undefined, headers);
      expect(stable.status).toBe(200);
      expect(Buffer.from(await stable.arrayBuffer()).equals(jars.get(script)!)).toBe(true);
      expect((await request(["start", ...path], nonce, headers)).status).toBe(200);
      expect((await call(["offer", script])).status).toBe(403);
    }
    expect(await (await call(["catalog"])).json()).toEqual([]);
  }, 45_000);
});

// Optional offline contract test against Matrix's packaged candidate classes.
async function checkPackagedClient(java: string, packages: string) {
  const { createServer } = await import("node:http");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const server = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const path = req.url!;
      const response = await serveMarket(new Request(origin + path, {
        method: req.method, headers: req.headers as Record<string, string>,
        body: chunks.length ? Buffer.concat(chunks).toString("ascii") : undefined,
      }), path.slice("/api/matrix/scripts/".length).split("/"));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(500).end();
    }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing loopback port");
    const { stdout } = await promisify(execFile)(java, [
      "@" + process.env.MATRIX_BUILDER_JAVA_ARGS, "http://127.0.0.1:" + address.port, packages,
    ], { timeout: 30000 });
    expect(stdout).toContain("PASS packaged candidate delivery");
  } finally {
    server.close();
  }
}
