# Matrix Windows pilot downloads

BruLiteSite serves `manifest.txt` and `signature.txt` for each pilot feed. The launcher requests the MSI using the SHA-256 from that manifest. The rewrite in `next.config.ts` keeps the existing URL working with HTTP 200 for installed launchers. The MSI bytes live in the public `matrix-windows-pilot` Vercel Blob store.

## Publish a pilot MSI

Use the current Windows pilot release procedure to verify the built MSI and its package receipt. Use a credential for the dedicated pilot store when uploading. Its BruLiteSite development credential is `MATRIX_PILOT_BLOB_READ_WRITE_TOKEN`. Load it into the release shell as `BLOB_READ_WRITE_TOKEN` and keep it out of source control, command arguments, and logs.

Upload the MSI at the key derived from the receipt. The existing publisher uses `pc-pilot-v2`.

```text
vercel blob put <MSI-file> --pathname matrix-launchers/pc-pilot-v2/artifacts/<sha256>.msi --content-type application/x-msi --multipart
```

Use a deterministic pathname without any random suffix. Leave overwrite disabled so a published hash always refers to the same bytes. Download the artifact through `https://www.matrixclient.net/matrix-releases/pc-pilot-v2/artifacts/<sha256>.msi` and verify HTTP 200 without redirects, the byte length, and the SHA-256 before changing the offer.

Publish the new signed manifest and signature together in the usual feed directory. Keep the currently offered artifact for each supported feed and the most recent known-good rollback. Never commit MSI binaries to `public`. Preserve the legacy `pc-pilot` offer while it still serves installed launchers.
