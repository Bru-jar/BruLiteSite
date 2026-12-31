import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { expect, test } from "vitest";
import { normalizeArtwork } from "./matrix-artwork-server";

test("large JPEGs get a compact launcher PNG and WebP gets the standard cover", async () => {
  const noisy = sharp(randomBytes(720 * 320 * 3), { raw: { width: 720, height: 320, channels: 3 } });
  const jpg = await noisy.jpeg({ quality: 96 }).toBuffer();
  const small = await normalizeArtwork(new File([new Uint8Array(jpg)], "photo.jpg"));
  expect(small.length).toBeLessThan(200_000);
  expect(await sharp(small).metadata()).toMatchObject({ width: 450, height: 200, format: "png" });
  const webp = await sharp({ create: { width: 300, height: 300, channels: 3, background: "green" } })
    .webp().toBuffer();
  const normal = await normalizeArtwork(new File([new Uint8Array(webp)], "cover.webp"));
  expect(await sharp(normal).metadata()).toMatchObject({ width: 720, height: 320, format: "png" });
});

test("rejects oversized uploads and damaged PNGs", async () => {
  for (const data of [new Uint8Array(2_000_001), new Uint8Array([137,80,78,71,13,10,26,10])]) {
    await expect(normalizeArtwork(new File([data], "cover.png"))).rejects.toThrow("Invalid artwork");
  }
});
