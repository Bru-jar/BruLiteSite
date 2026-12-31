"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { artworkUploadLimit, artworkUrl, defaultArtwork } from "@/lib/matrix-artwork";

export function ScriptArtwork({ id, custom, endpoint }: { id: string; custom: boolean; endpoint: string }) {
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const src = preview || (custom || defaultArtwork.has(id) ? artworkUrl(id) : "");
  return <details className="text-sm">
    <summary className="cursor-pointer py-1 text-primary">
      {custom ? "Edit cover" : defaultArtwork.has(id) ? "Replace default cover" : "Add cover"}
    </summary>
    <div className="my-3 flex flex-wrap items-center gap-4 rounded border border-border p-3">
      <div className="grid h-20 w-[180px] place-items-center overflow-hidden rounded bg-[#0c1711] text-muted">
        {src ? <Image src={src} alt={id + " cover"} width={180} height={80} unoptimized
          className="h-20 w-[180px] object-contain" /> : "No cover"}
      </div>
      <div className="min-w-0 flex-1 basis-80 space-y-2">
        <p>Public cover for all versions in the launcher and web library.</p>
        <p className="text-muted">720 × 320 recommended (9:4). PNG, JPEG or WebP up to 2 MB.</p>
        <form action={endpoint} method="post" encType="multipart/form-data" className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="script" value={id} />
          <input type="file" name="artwork" aria-label={"Choose cover for " + id} required
            className="max-w-full file:mr-2 file:cursor-pointer file:rounded file:bg-surface-2 file:px-2 file:py-1"
            accept="image/png,image/jpeg,image/webp" onChange={e => {
              const file = e.target.files?.[0];
              const invalid = file && (file.size > artworkUploadLimit || !["image/png","image/jpeg","image/webp"].includes(file.type));
              setError(invalid ? "Choose a PNG, JPEG or WebP up to 2 MB." : "");
              setPreview(file && !invalid ? URL.createObjectURL(file) : "");
            }} />
          <button name="action" value="set-artwork" disabled={!!error}
            className="rounded bg-primary px-3 py-1 font-semibold text-background disabled:opacity-50">Save cover</button>
        </form>
        {error && <p role="alert">{error}</p>}
        {custom && <form action={endpoint} method="post">
          <input type="hidden" name="script" value={id} />
          <button name="action" value="reset-artwork" className="text-muted underline">
            {defaultArtwork.has(id) ? "Restore default cover" : "Remove cover"}
          </button>
        </form>}
      </div>
    </div>
  </details>;
}
