// Restore from verified local archives without changing offers, grants or release history.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { neon } from "@neondatabase/serverless";
import { packagePath, readScriptManifest, verifyScriptJar } from "../src/lib/matrix-script-package";
import { packageStore } from "../src/lib/matrix-package-store";

async function main() {
  const [, , directory, mode] = process.argv;
  if (!directory || process.argv.length > 4 || (mode && mode !== "--apply"))
    throw new Error("Usage: restore-matrix-packages.ts <archive directory> [--apply]");
  const database = process.env.DATABASE_URL?.trim();
  const pin = process.env.MATRIX_SCRIPT_PUBLISHER_PUBLIC_KEY?.trim();
  const namespace = process.env.MATRIX_SCRIPT_PACKAGE_NAMESPACE?.trim();
  if (!database || !pin || !namespace || !/^[a-z0-9-]{1,40}$/.test(namespace))
    throw new Error("Missing marketplace configuration");
  const sql = neon(database);
  const rows = await sql`SELECT l.id,l.published_version,r.manifest,r.signature,r.digest,r.manifest_digest
    FROM matrix_scripts.listings l LEFT JOIN matrix_scripts.releases r
    ON l.id=r.script_id AND r.version=l.published_version
    WHERE l.published_version IS NOT NULL ORDER BY l.id`;
  if (!rows.length) throw new Error("No published releases");
  const releases = [];
  for (const row of rows) {
    const manifest = readScriptManifest(Buffer.from(row.manifest), row.signature, pin);
    const { script, version, digest, manifestDigest } = manifest;
    if (script !== row.id || version !== row.published_version || digest !== row.digest ||
        manifestDigest !== row.manifest_digest) throw new Error("Release identity mismatch");
    const bytes = await readFile(join(directory, digest + ".jar"));
    verifyScriptJar(bytes, manifest);
    releases.push({ path: packagePath(namespace, script, version, digest), manifest, bytes });
    console.log("Verified signed archive", script, version, digest);
  }
  if (mode !== "--apply") return;
  if (process.env.MATRIX_SCRIPT_STORAGE !== "r2") throw new Error("Apply requires R2");
  const store = packageStore();
  for (const { path, manifest, bytes } of releases) {
    try {
      await store.create(path, bytes);
    } catch (error) {
      if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 412) throw error;
    }
    const stream = await store.read(path);
    if (!stream) throw new Error("Missing R2 object");
    const reader = stream.getReader();
    let offset = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!bytes.subarray(offset, offset + value.length).equals(value)) {
        await reader.cancel();
        throw new Error("Stored object mismatch");
      }
      offset += value.length;
    }
    if (offset !== bytes.length) throw new Error("Incomplete stored object");
    console.log("Verified private R2 readback", manifest.script, manifest.version);
  }
}

main().catch(error => {
  console.error("Restore stopped", error.name, error.code ?? error.$metadata?.httpStatusCode ?? "");
  process.exitCode = 1;
});
