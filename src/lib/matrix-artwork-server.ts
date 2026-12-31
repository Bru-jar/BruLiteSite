import sharp from "sharp";
import { artworkLimit, artworkUploadLimit } from "./matrix-artwork";
import { isQuest, isScript } from "./matrix-script-package";

export function artworkPath(namespace: string, script: string, digest: string) {
  if (!/^[a-z0-9-]{1,40}$/.test(namespace) || !isScript(script) || isQuest(script) ||
      !/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid artwork identity.");
  return `matrix/script-market/${namespace}/${script}/artwork/${digest}.png`;
}

export async function normalizeArtwork(file: FormDataEntryValue | null) {
  const invalid = new Error("Invalid artwork. Choose a single PNG, JPEG or WebP up to 2 MB and 16 megapixels.");
  if (!(file instanceof File) || !file.size || file.size > artworkUploadLimit) throw invalid;
  const bytes = Buffer.from(await file.arrayBuffer());
  const magic = bytes.toString("hex", 0, 12);
  if (!/^(89504e470d0a1a0a|ffd8ff|52494646.{8}57454250)/.test(magic)) throw invalid;
  try {
    const source = sharp(bytes, { limitInputPixels: 16_000_000, failOn: "warning" });
    const meta = await source.metadata();
    if (!["png", "jpeg", "webp"].includes(meta.format) || (meta.pages ?? 1) > 1) throw invalid;
    // Preserve the whole image, strip metadata, and fit both marketplace surfaces.
    const fit = (width: number, height: number) => source.clone().autoOrient().resize(width, height, {
      fit: "contain", background: "#0c1711",
    });
    const png = await fit(720, 320).png().toBuffer();
    if (png.length < 200_000) return png;
    const compact = await fit(450, 200)
      .png({ palette: true, effort: 3 }).toBuffer();
    if (compact.length <= artworkLimit) return compact;
  } catch {
    throw invalid;
  }
  throw invalid;
}
