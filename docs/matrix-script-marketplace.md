# Matrix script publishing

Open **Beta → Manage Matrix scripts** at `/matrix/scripts` to upload signed Mining, Motherlode Mine and Woodcutting packages. Uploading creates a draft. Publish selects the release for new starts. Withdraw stops new starts for that version. The Account access form grants or revokes a script for a Matrix account's Discord ID.

On an existing marketplace database, apply `scripts/matrix-scripts-motherlode.sql` before enabling the new catalogue entry in the site. The migration adds an unpublished Motherlode Mine listing and preserves existing releases and grants. For a fresh database, `scripts/matrix-scripts.sql` creates all three listings.

## Isolated preview

- Link the feature branch to the existing BruLiteSite Vercel project and confirm its exact preview origin. Configure the site's existing staff web sign-in and Matrix desktop sign-in on that origin, with the approved test account. Point `NEXT_PUBLIC_APP_URL` and `MATRIX_AUTH_ORIGIN` to the preview.
- Use an isolated Neon database or branch. Apply the site's ordinary schema for web sign-in and `scripts/matrix-auth.sql` and `scripts/matrix-scripts.sql` there.
- Set `MATRIX_PACKAGE_READ_WRITE_TOKEN` for a private Matrix Blob store distinct from the public image proxy store. Set a unique `MATRIX_SCRIPT_PACKAGE_NAMESPACE` for the preview.
- Set `MATRIX_SCRIPT_PUBLISHER_PUBLIC_KEY` to the Base64 Ed25519 public pin from the script publisher's custody. Give the launcher the same pin, and leave the private key on the publisher's machine.
- In the preview staff page, upload each JAR, its exact `manifest.txt` and `signature.txt`. Publish and grant each script to the test account. Check one cold and one warm start per script, revoke each grant, and check that the warm start is denied.

The desktop uses the Matrix bearer session. Catalogue information is advisory. A fresh start decision for the exact manifest is required after a cache lookup or download, and before script loading. The initial release checks new starts. Revocation affects subsequent starts.

## Offline integration test

Set `MATRIX_SCRIPT_TEST_PACKAGES` to a test-package directory containing `test-publisher/script-publisher-public.txt`, `upload-mining` and `upload-woodcutting`, as produced by the Matrix script signing tool. Also set `MATRIX_MOTHERLODE_TEST_JAR` to the standalone Motherlode Mine JAR to test that package with an ephemeral fixture key. Run `npm test -- src/lib/matrix-script-market.test.ts`. The tests use an in-memory Postgres database and a private storage fixture.
