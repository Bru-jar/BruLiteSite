import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { artworkLimit, defaultArtwork } from "@/lib/matrix-artwork";
import { artworkPath } from "@/lib/matrix-artwork-server";
import { isQuest, isScript, sha256 } from "@/lib/matrix-script-package";
import { boundedBody, privateHeaders, reply, scriptMarket } from "@/lib/matrix-script-market";

export const runtime = "nodejs";

function image(bytes: Buffer) {
  return new Response(new Uint8Array(bytes), { headers: { ...privateHeaders, "Content-Type": "image/png" } });
}

// The launcher fetches covers without a token. Never accept an object key or redirect to storage.
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const id = file.endsWith(".png") ? file.slice(0, -4) : "";
  if (!isScript(id) || isQuest(id)) return reply("Not found", 404);
  let failed = false;
  try {
    const market = scriptMarket();
    const [row] = await market.sql`SELECT to_jsonb(l)->>'artwork_digest' AS digest
      FROM matrix_scripts.listings l WHERE id = ${id}`;
    if (row?.digest) {
      const key = artworkPath(market.namespace, id, row.digest);
      const stream = await market.packages.read(key, AbortSignal.timeout(3000));
      if (stream) {
        const png = await boundedBody(new Response(stream), artworkLimit);
        if (sha256(png) === row.digest) return image(png);
      }
      failed = true;
    }
  } catch {
    failed = true;
  }
  if (defaultArtwork.has(id)) {
    return image(await readFile(join(process.cwd(), "public/matrix-script-defaults", file)));
  }
  return failed ? reply("Artwork unavailable", 503) : reply("Not found", 404);
}
