import { artworkUrl, defaultArtwork } from "./matrix-artwork";
import { artworkPath, normalizeArtwork } from "./matrix-artwork-server";
import { neon } from "@neondatabase/serverless";
import { packageStore } from "@/lib/matrix-package-store";
import { randomUUID } from "node:crypto";
import { readMatrixAuthConfig, verifiedMatrixDesktopSession } from "@/lib/matrix-auth/handler";
import { matrixAuthStore } from "@/lib/matrix-auth/store";
import {
  compatible, isCandidateScript, isQuest, isScript, jarLimit, manifestLimit, readScriptManifest, sdkCompatibility,
  packagePath, sha256, verifyScriptJar, versionPattern,
} from "@/lib/matrix-script-package";
import type { QuestId, ScriptId } from "@/lib/matrix-script-package";

export const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
export const reply = (message: string, status = 200) => new Response(message, { status, headers: privateHeaders });
const accountId = /^[0-9]{17,20}$/;

export function scriptMarket() {
  const database = process.env.DATABASE_URL?.trim();
  const key = process.env.MATRIX_SCRIPT_PUBLISHER_PUBLIC_KEY?.trim();
  const namespace = process.env.MATRIX_SCRIPT_PACKAGE_NAMESPACE?.trim();
  if (!database || !key || !namespace || !/^[a-z0-9-]{1,40}$/.test(namespace))
    throw new Error("Matrix script marketplace is unavailable.");
  return { sql: neon(database), packages: packageStore(), key, namespace };
}
type Market = ReturnType<typeof scriptMarket>;

export async function boundedBody(request: Request | Response, limit: number) {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > limit)) throw new Error("Request is too large.");
  if (!request.body) throw new Error("Missing request body.");
  const reader = request.body.getReader();
  const parts: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(parts, total);
      total += value.length;
      if (total > limit) {
        await reader.cancel();
        throw new Error("Request is too large.");
      }
      parts.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
}

export async function marketAccount(request: Request, market: Market) {
  const config = readMatrixAuthConfig(process.env);
  if (typeof config === "string") throw new Error("Matrix sign-in is unavailable.");
  return verifiedMatrixDesktopSession(request, config.allowedUserId,
    matrixAuthStore((statement, parameters) => market.sql.query(statement, parameters)));
}

type Release = { artwork_digest: string | null; script_id: ScriptId; version: string; digest: string; manifest_digest: string;
  manifest: string; signature: string; entitled: boolean; development: boolean };

async function effectiveReleases(market: Market, account: string, script?: ScriptId, candidate = false) {
  if (candidate) {
    const rows = await market.sql`
      SELECT r.*, to_jsonb(l)->>'artwork_digest' AS artwork_digest, true AS entitled, true AS development
      FROM matrix_scripts.listings l
      JOIN matrix_scripts.candidate_grants g ON g.script_id = l.id AND g.account_id = ${account}
        AND (g.expires_at IS NULL OR g.expires_at > now())
      JOIN matrix_scripts.releases r ON r.script_id = l.id AND r.version = l.development_version
        AND r.version = g.version AND r.version IS DISTINCT FROM l.published_version
      WHERE (${script ?? null}::text IS NULL OR l.id = ${script ?? null})
      ORDER BY r.script_id`;
    return rows as Release[];
  }
  const rows = await market.sql`
    SELECT r.*, to_jsonb(l)->>'artwork_digest' AS artwork_digest, g.account_id IS NOT NULL AS entitled,
      COALESCE(g.tester AND l.id LIKE 'quest-%' AND l.development_version = r.version, false) AS development
    FROM matrix_scripts.listings l
    LEFT JOIN matrix_scripts.grants g ON g.account_id = ${account} AND g.script_id = l.id
      AND (g.expires_at IS NULL OR g.expires_at > now())
    JOIN matrix_scripts.releases r ON r.script_id = l.id AND r.version =
      COALESCE(CASE WHEN g.tester AND l.id LIKE 'quest-%' THEN l.development_version END, l.published_version)
    WHERE (${script ?? null}::text IS NULL OR l.id = ${script ?? null})
    ORDER BY r.script_id`;
  return rows as Release[];
}

export async function readCatalogue(market: Market, account: string, candidate = false) {
  const rows = await effectiveReleases(market, account, undefined, candidate);
  return rows.filter((row): row is Release & { script_id: Exclude<ScriptId, QuestId> } => !isQuest(row.script_id)).map(row => ({ script: row.script_id, version: row.version, available: row.entitled,
    ...(row.artwork_digest || defaultArtwork.has(row.script_id) ? { image: artworkUrl(row.script_id) } : {}) }));
}

export async function serveMarket(request: Request, operation: string[]) {
  const market = scriptMarket();
  const account = await marketAccount(request, market);
  if (!account) return reply("Sign in to Matrix before starting scripts.", 401);
  const candidate = operation[0] === "candidate";
  if (candidate) operation = operation.slice(1);
  const [action, script, version, digest] = operation;
  if (candidate && !(action === "catalog" && operation.length === 1) &&
      !(["offer", "download", "start"].includes(action) && isCandidateScript(script))) {
    return reply("Unknown candidate operation.", 404);
  }
  if (action === "statistics" && operation.length === 1) return serveStatistics(request, market, account);
  const nonce = request.method === "POST" && action === "start"
    ? (await boundedBody(request, 64)).toString("ascii") : "";
  if (request.method === "POST" && !/^[0-9a-f]{64}$/.test(nonce)) return reply("Invalid start request.", 400);
  if (request.method === "GET" && action === "catalog" && operation.length === 1) {
    const catalogue = await readCatalogue(market, account, candidate);
    if (request.headers.get("accept") === "text/plain") {
      return new Response(["MATRIX-SCRIPT-CATALOG-1", ...catalogue.map(row =>
        [row.script, row.version, row.available, Boolean(row.image)].join("\t")), ""].join("\n"),
      { headers: { ...privateHeaders, "Content-Type": "text/plain; charset=utf-8", Vary: "Accept" } });
    }
    return Response.json(catalogue, { headers: privateHeaders });
  }
  if (request.method === "GET" && action === "catalog" && script === "quests" && operation.length === 2) {
    const rows = (await effectiveReleases(market, account)).filter(row => isQuest(row.script_id) && row.entitled);
    return reply(["MATRIX-QUEST-CATALOG-1", ...rows.map(row =>
      [row.script_id, row.version, row.development ? "development" : "published"].join("\t")), ""].join("\n"));
  }
  if (!isScript(script)) return reply("Unknown script.", 404);
  const [row] = await effectiveReleases(market, account, script, candidate);
  if (!row?.entitled) return reply("This script is unavailable for your Matrix account.", 403);
  const manifest = readScriptManifest(Buffer.from(row.manifest, "utf8"), row.signature, market.key);
  if (manifest.script !== script || manifest.version !== row.version || manifest.digest !== row.digest ||
      manifest.manifestDigest !== row.manifest_digest) return reply("Invalid script metadata.", 503);
  const launcher = request.headers.get("x-matrix-launcher") ?? "";
  if (!compatible(launcher, manifest.launcher) || request.headers.get("x-matrix-sdk") !== sdkCompatibility) {
    return reply("Update Matrix before starting this script.", 409);
  }
  if (request.method === "GET" && action === "offer" && operation.length === 2) {
    return reply(Buffer.from(row.manifest, "utf8").toString("base64") + "\n" + row.signature + "\n");
  }
  if (version !== manifest.version || digest !== manifest.manifestDigest || operation.length !== 4) {
    return reply("The published script changed. Start again.", 409);
  }
  if (request.method === "GET" && action === "download") {
    const stream = await market.packages.read(packagePath(market.namespace, script, version, row.digest), request.signal)
      .catch(() => null);
    if (!stream) return reply("The script package is unavailable.", 503);
    return new Response(stream, { headers: { ...privateHeaders, "Content-Type": "application/octet-stream" } });
  }
  if (request.method === "POST" && action === "start") {
    return reply(["MATRIX-SCRIPT-START-1", nonce, account, script, version, digest,
      randomUUID(), Math.floor(Date.now() / 1000) + 20, ""].join("\n"));
  }
  return reply("Unknown script operation.", 404);
}

export function readRunEvent(body: string) {
  const match = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\n([0-9]{1,10})\n([0-9]{1,10})\n$/.exec(body);
  if (!match || match[0] !== body) return null;
  const seconds = Number(match[2]);
  const xp = Number(match[3]);
  if (seconds > 31_536_000 || xp > 5_000_000_000 || (seconds === 0 && xp === 0)) return null;
  return { id: match[1], seconds, xp };
}

async function serveStatistics(request: Request, market: Market, account: string) {
  if (request.method === "POST") {
    let event;
    try {
      event = readRunEvent(new TextDecoder("utf-8", { fatal: true }).decode(await boundedBody(request, 128)));
    } catch {
      return reply("Invalid script statistics event.", 400);
    }
    if (!event) return reply("Invalid script statistics event.", 400);
    await market.sql`
      INSERT INTO matrix_scripts.run_statistics (account_id, run_id, active_seconds, xp)
      VALUES (${account}, ${event.id}, ${event.seconds}, ${event.xp})
      ON CONFLICT (account_id, run_id) DO NOTHING`;
    return reply("MATRIX-RUN-SAVED-1\n");
  }
  if (request.method !== "GET") return reply("Unknown script statistics operation.", 405);
  const totals = await readRunTotals(market, account);
  return reply(["MATRIX-RUN-TOTALS-1", totals.personalSeconds, totals.personalXp,
    totals.globalSeconds, totals.globalXp, ""].join("\n"));
}

export async function readRunTotals(market: Market, account: string) {
  const [totals] = await market.sql`
    SELECT
      COALESCE(SUM(active_seconds) FILTER (WHERE account_id = ${account}), 0)::text AS personal_seconds,
      COALESCE(SUM(xp) FILTER (WHERE account_id = ${account}), 0)::text AS personal_xp,
      COALESCE(SUM(active_seconds), 0)::text AS global_seconds,
      COALESCE(SUM(xp), 0)::text AS global_xp
    FROM matrix_scripts.run_statistics`;
  return {
    personalSeconds: String(totals.personal_seconds), personalXp: String(totals.personal_xp),
    globalSeconds: String(totals.global_seconds), globalXp: String(totals.global_xp),
  };
}

async function createImmutable(market: Market, pathname: string, bytes: Buffer) {
  try {
    await market.packages.create(pathname, bytes);
  } catch (error) {
    // A previous upload may have stored the object before the database write completed.
    const stream = await market.packages.read(pathname).catch(() => null);
    if (!stream) throw error;
    const stored = await boundedBody(new Response(stream), bytes.length);
    if (!stored.equals(bytes)) throw error;
  }
}

export async function storeRelease(market: Market, actor: string, form: FormData) {
  const jarFile = form.get("jar");
  const manifestFile = form.get("manifest");
  const signatureFile = form.get("signature");
  if (!(jarFile instanceof File) || jarFile.size > jarLimit ||
      !(manifestFile instanceof File) || manifestFile.size > manifestLimit ||
      !(signatureFile instanceof File) || signatureFile.size > 256) throw new Error("Invalid script upload.");
  const bytes = Buffer.from(await jarFile.arrayBuffer());
  const signature = (await signatureFile.text()).replace(/\r?\n$/, "");
  const manifest = readScriptManifest(Buffer.from(await manifestFile.arrayBuffer()), signature, market.key);
  verifyScriptJar(bytes, manifest);
  const existing = await market.sql`SELECT manifest_digest, signature FROM matrix_scripts.releases
    WHERE script_id = ${manifest.script} AND version = ${manifest.version}`;
  if (existing.length) {
    if (existing[0].manifest_digest !== manifest.manifestDigest || existing[0].signature !== signature) {
      throw new Error("This script version already exists with different signed bytes.");
    }
    return;
  }
  const pathname = packagePath(market.namespace, manifest.script, manifest.version, manifest.digest);
  await createImmutable(market, pathname, bytes);
  if (isQuest(manifest.script)) {
    await market.sql`INSERT INTO matrix_scripts.listings (id) VALUES (${manifest.script}) ON CONFLICT DO NOTHING`;
  }
  await market.sql`WITH inserted AS (
    INSERT INTO matrix_scripts.releases (script_id, version, digest, manifest_digest, manifest, signature)
    VALUES (${manifest.script}, ${manifest.version}, ${manifest.digest},
      ${manifest.manifestDigest}, ${manifest.raw}, ${signature})
    ON CONFLICT DO NOTHING RETURNING script_id, version
  ) INSERT INTO matrix_scripts.audit (actor, action, script_id, detail)
    SELECT ${actor}, 'upload', script_id, version FROM inserted`;
  const current = await market.sql`SELECT manifest_digest, signature FROM matrix_scripts.releases
    WHERE script_id = ${manifest.script} AND version = ${manifest.version}`;
  if (current[0]?.manifest_digest !== manifest.manifestDigest || current[0]?.signature !== signature) {
    throw new Error("This script version already exists with different signed bytes.");
  }
}

export async function updateMarket(market: Market, actor: string, form: FormData) {
  const action = form.get("action");
  if (action === "upload") return storeRelease(market, actor, form);
  const script = form.get("script");
  if (!isScript(script)) throw new Error("Unknown script.");
  if (action === "set-artwork" || action === "reset-artwork") {
    if (isQuest(script)) throw new Error("Unsupported quest artwork.");
    let digest = null;
    if (action === "set-artwork") {
      const png = await normalizeArtwork(form.get("artwork"));
      digest = sha256(png);
      await createImmutable(market, artworkPath(market.namespace, script, digest), png);
    }
    const rows = await market.sql`WITH changed AS (
      UPDATE matrix_scripts.listings SET artwork_digest = ${digest} WHERE id = ${script} RETURNING id
    ) INSERT INTO matrix_scripts.audit (actor, action, script_id, detail)
      SELECT ${actor}, ${action}, id, ${digest ?? "default"} FROM changed RETURNING id`;
    if (!rows.length) throw new Error("Unknown script.");
    return;
  }
  if ((isQuest(script) || isCandidateScript(script)) && (action === "develop" || action === "end-development")) {
    const version = form.get("version");
    if (typeof version !== "string" || !versionPattern.test(version)) throw new Error("Invalid release version.");
    const selected = action === "develop" ? version : null;
    const rows = await market.sql`WITH changed AS (
      UPDATE matrix_scripts.listings SET development_version = ${selected}
      WHERE id = ${script} AND (CASE WHEN ${selected}::text IS NULL THEN development_version = ${version} ELSE
        published_version IS DISTINCT FROM ${version} AND EXISTS (
          SELECT FROM matrix_scripts.releases WHERE script_id = ${script} AND version = ${version}
        ) END) RETURNING id
    ) INSERT INTO matrix_scripts.audit (actor, action, script_id, detail)
      SELECT ${actor}, ${action}, id, ${version} FROM changed RETURNING id`;
    if (rows.length !== 1) throw new Error("Release was not found.");
    return;
  }
  if (action === "publish" || action === "withdraw") {
    const version = form.get("version");
    if (typeof version !== "string" || !versionPattern.test(version)) throw new Error("Invalid release version.");
    const selected = action === "withdraw" ? null : version;
    const rows = await market.sql`WITH changed AS (
      UPDATE matrix_scripts.listings SET published_version = ${selected},
        development_version = NULLIF(development_version, ${version})
      WHERE id = ${script} AND (CASE WHEN ${selected}::text IS NULL THEN published_version = ${version} ELSE EXISTS (
        SELECT FROM matrix_scripts.releases WHERE script_id = ${script} AND version = ${version}
      ) END) RETURNING id
    ) INSERT INTO matrix_scripts.audit (actor, action, script_id, detail)
      SELECT ${actor}, ${action}, id, ${version} FROM changed
      RETURNING id`;
    if (rows.length !== 1) throw new Error("Release was not found.");
    return;
  }
  const account = form.get("account");
  if (typeof account !== "string" || !accountId.test(account)) throw new Error("Invalid Matrix account ID.");
  if (action === "revoke-candidate" && isCandidateScript(script)) {
    await market.sql`WITH changed AS (
      DELETE FROM matrix_scripts.candidate_grants WHERE account_id = ${account} AND script_id = ${script}
      RETURNING script_id, version
    ) INSERT INTO matrix_scripts.audit (actor, action, script_id, detail)
      SELECT ${actor}, ${action}, script_id, ${account} || ' ' || version FROM changed`;
    return;
  }
  if (action === "revoke") {
    await market.sql`WITH changed AS (
      DELETE FROM matrix_scripts.grants WHERE account_id = ${account} AND script_id = ${script}
      RETURNING script_id
    ) INSERT INTO matrix_scripts.audit (actor, action, script_id, detail)
      SELECT ${actor}, 'revoke', script_id, ${account} FROM changed`;
    return;
  }
  const tester = action === "grant-test" && isQuest(script);
  const candidate = action === "grant-candidate" && isCandidateScript(script);
  if (!candidate && !tester && action !== "grant") throw new Error("Invalid marketplace action.");
  const requested = form.get("expires");
  if (typeof requested !== "string") throw new Error("Invalid expiry.");
  const expires = requested ? new Date(requested + "T23:59:59.999Z") : null;
  if (expires && (!/^\d{4}-\d{2}-\d{2}$/.test(requested) || !Number.isFinite(expires.valueOf()) ||
      expires.toISOString().slice(0, 10) !== requested || expires <= new Date())) throw new Error("Invalid expiry.");
  if (candidate) {
    const version = form.get("version");
    if (typeof version !== "string" || !versionPattern.test(version)) throw new Error("Invalid release version.");
    const rows = await market.sql`WITH changed AS (
      INSERT INTO matrix_scripts.candidate_grants (account_id, script_id, version, expires_at)
      SELECT ${account}, id, development_version, ${expires?.toISOString() ?? null}
      FROM matrix_scripts.listings WHERE id = ${script} AND development_version = ${version}
        AND published_version IS DISTINCT FROM ${version}
      ON CONFLICT (account_id, script_id) DO UPDATE SET version = excluded.version, expires_at = excluded.expires_at
      RETURNING script_id
    ) INSERT INTO matrix_scripts.audit (actor, action, script_id, detail)
      SELECT ${actor}, ${action}, script_id, ${account + " " + version + (expires ? " until " + expires.toISOString() : "")}
      FROM changed RETURNING id`;
    if (rows.length !== 1) throw new Error("Candidate selection changed.");
    return;
  }
  await market.sql`WITH changed AS (
    INSERT INTO matrix_scripts.grants (account_id, script_id, expires_at, tester)
    VALUES (${account}, ${script}, ${expires?.toISOString() ?? null}, ${tester})
    ON CONFLICT (account_id, script_id) DO UPDATE SET expires_at = excluded.expires_at, tester = excluded.tester RETURNING script_id
  ) INSERT INTO matrix_scripts.audit (actor, action, script_id, detail)
    SELECT ${actor}, ${action}, script_id, ${account + (expires ? " until " + expires.toISOString() : "")} FROM changed`;
}
