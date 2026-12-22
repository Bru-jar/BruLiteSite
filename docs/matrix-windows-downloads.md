# Matrix Windows pilot downloads

BruLiteSite serves `manifest.txt` and `signature.txt` for the Windows pilot. The launcher requests the MSI using the SHA-256 from that manifest. The rewrite in `next.config.ts` keeps the existing URL working with HTTP 200 for installed launchers. Set `MATRIX_LAUNCHER_STORAGE=r2` at build time to use the public `matrix-launchers` R2 bucket via `downloads.matrixclient.net`. The default is the original Vercel Blob destination.

## Publish a pilot MSI

For R2, verify the built MSI and package receipt. In the release shell only, provide `MATRIX_R2_ACCOUNT_ID`, `MATRIX_R2_LAUNCHERS_ACCESS_KEY_ID` and `MATRIX_R2_LAUNCHERS_SECRET_ACCESS_KEY` scoped to the Windows bucket. Keep write credentials off the website and out of source control, command arguments and logs.

Upload the MSI at the key derived from the receipt. The existing publisher uses `pc-pilot-v2`.

```text
node <matrix-checkout>/tools/rebuild/Stage-PcPilotInstaller.mjs <MSI-file> <sha256>
```

Use a deterministic pathname without any random suffix. Leave overwrite disabled so a published hash always refers to the same bytes. Download the artifact through `https://www.matrixclient.net/matrix-releases/pc-pilot-v2/artifacts/<sha256>.msi` and verify HTTP 200 without redirects, the byte length, and the SHA-256 before changing the offer.

Publish the new signed manifest and signature together in the usual feed directory. Keep the last three published installers using Matrix's Retain-PcPilotInstallers tool after live verification. Never commit MSI binaries to `public`.
