# Matrix script publishing

Open **Beta → Manage Matrix scripts** at `/matrix/scripts` to upload signed Mining, Motherlode Mine and Woodcutting packages. Uploading creates a draft. Publish selects the release for new starts. Withdraw stops new starts for that version. The Account access form grants or revokes a script for a Matrix account's Discord ID.

For an existing marketplace, apply outstanding migrations in order. The original Motherlode migration precedes `scripts/matrix-scripts-quests.sql`, followed by `scripts/matrix-scripts-thieving.sql`. The latter preserves existing releases and grants and adds an unpublished Thieving listing. For a fresh database, `scripts/matrix-scripts.sql` creates all four standalone listings. Publishing and granting account access remain separate staff actions.

## Storage migration

The server reads `MATRIX_SCRIPT_STORAGE`. Unset or `blob` retains private Vercel Blob. For `r2`, set server-only `MATRIX_R2_ACCOUNT_ID`, `MATRIX_R2_PACKAGES_ACCESS_KEY_ID` and `MATRIX_R2_PACKAGES_SECRET_ACCESS_KEY`. Use an object read/write credential scoped to the private `matrix-packages` bucket. Leave its public endpoints disabled. Keep the namespace, publisher pin and database unchanged. Keep Android delivery and the public image store separate.

Restore each published JAR as `<lowercase SHA-256>.jar` in a private archive directory outside source control. From the website checkout run `npx tsx scripts/restore-matrix-packages.ts <directory>` with production database access and the existing publisher pin and namespace. This checks the signed manifests and all JARs without writing. With R2 selected in the migration shell, repeat with `--apply` to create and compare immutable objects. The tool never edits listings or grants. Inventory any additional development or historical releases separately before retiring Blob.

Check the restored objects before enabling the production flag. Verify entitled first download, warm start, denied download, revocation and quest discovery. No automatic fallback to another store. To revert, restore the prior flag and redeploy only after verifying the original objects are available.

## Isolated preview

- Link the feature branch to the existing BruLiteSite Vercel project and confirm its exact preview origin. Configure the site's existing staff web sign-in and Matrix desktop sign-in on that origin, with the approved test account. Point `NEXT_PUBLIC_APP_URL` and `MATRIX_AUTH_ORIGIN` to the preview.
- Use an isolated Neon database or branch. Apply the site's ordinary schema for web sign-in and `scripts/matrix-auth.sql` and `scripts/matrix-scripts.sql` there.
- Set `MATRIX_PACKAGE_READ_WRITE_TOKEN` for a private Matrix Blob store distinct from the public image proxy store. Set a unique `MATRIX_SCRIPT_PACKAGE_NAMESPACE` for the preview.
- Set `MATRIX_SCRIPT_PUBLISHER_PUBLIC_KEY` to the Base64 Ed25519 public pin from the script publisher's custody. Give the launcher the same pin, and leave the private key on the publisher's machine.
- In the preview staff page, upload each JAR, its exact `manifest.txt` and `signature.txt`. Publish and grant each script to the test account. Check one cold and one warm start per script, revoke each grant, and check that the warm start is denied.

The desktop uses the Matrix bearer session. Catalogue information is advisory. A fresh start decision for the exact manifest is required after a cache lookup or download, and before script loading. The initial release checks new starts. Revocation affects subsequent starts.

## Offline integration test

Set `MATRIX_SCRIPT_TEST_PACKAGES` to a test-package directory containing `test-publisher/script-publisher-public.txt`, `upload-mining` and `upload-woodcutting`, as produced by the Matrix script signing tool. Also set `MATRIX_MOTHERLODE_TEST_JAR` to the standalone Motherlode Mine JAR to test that package with an ephemeral fixture key. Run `npm test -- src/lib/matrix-script-market.test.ts`. The tests use an in-memory Postgres database and a private storage fixture.

## Quester

Apply `scripts/matrix-scripts-quests.sql` once after the Motherlode migration and before deploying this server revision. New databases use the updated `matrix-scripts.sql` directly. The migration preserves existing listings, releases and grants. Do not reapply the older Motherlode constraint after adding quests.

A signed `quest-<SDK quest ID>` package with entry `example.matrix.QuestScript` creates its listing on verified upload. Versions, private Blob paths, grants and audit records are per quest. Use the same three files as other scripts. No staff input selects an arbitrary class or download URL.

- **Release to testers** selects the development version. **Grant quest tester access** permits that account to see it. Testers fall back to the published version when testing ends.
- **Publish** selects the version for normal grants. Publishing the development version also ends its test. Publishing a different version leaves the test in place.
- **Withdraw** removes the published version. **Stop testing** separately removes the development version. Revoke access to deny both on the next start.
- `GET /api/matrix/scripts/catalog/quests` returns only effective, granted releases. The normal catalogue excludes quests for older launchers. Offer, download and start use the same effective release selection. No access is conferred by a cached catalogue.

To include signed quest delivery in the offline marketplace suite, also set `MATRIX_QUEST_TEST_PACKAGES=1` and include test-signed `upload-quest-17` and `upload-quest-17229` at version 0.0.1, minimum launcher 0.0.1, under `MATRIX_SCRIPT_TEST_PACKAGES`. Use the same fixture key as Mining and Woodcutting.

## Private Account Builder candidates

For an existing database apply `scripts/matrix-scripts-builder.sql` after the Wintertodt migration and before deploying this change. New installations use `scripts/matrix-scripts.sql`. Neither creates any candidate grants.

Upload a signed draft for each of `account-builder`, `woodcutting` and `mining`. Use **Release to testers** on each intended version. Under **Candidate access**, grant each required version to the individual Matrix account. Use the optional UTC expiry or revoke independently. A changed version requires a fresh grant. Stopping testing hides that version. Selecting the identical version again restores any unexpired grants unless revoked.

The candidate launcher uses `/api/matrix/scripts/candidate/` for its catalogue, offers, downloads and start decisions for these scripts. Each request requires an authenticated session. Missing grants produce no listing and no fallback. The normal catalogue and ordinary access remain separate. Quest tester behaviour is unchanged.

Promotion uses **Publish** on the same immutable package. It ends candidate selection for that release. Review existing published entitlements before promoting. No candidate grant becomes published access.

Set `MATRIX_BUILDER_TEST_PACKAGES` to the offline Matrix verifier's synthetic offers directory for the signed package test. Optional `MATRIX_BUILDER_JAVA` and `MATRIX_BUILDER_JAVA_ARGS` specify the Java executable and argument file for the packaged loopback fixture. Never use production packages or credentials for this fixture.

## Marketplace covers

For an existing database apply `scripts/matrix-script-artwork.sql` before enabling uploads. New installations include the nullable digest in `matrix-scripts.sql`. A missing column leaves catalogue reads on the built-in covers. Keep the same `MATRIX_SCRIPT_STORAGE=r2`, package namespace, private bucket and server credentials as script downloads.

Staff can add, replace or reset one public cover per non-quest listing. Covers are shared across published and candidate versions. Use a 720 × 320 image (9:4). PNG, JPEG and WebP uploads are limited to 2,000,000 bytes and 16 megapixels. The server fits the entire image, strips metadata and produces a PNG, using 450 × 200 indexed PNG for large output. The launcher limit is 250,000 bytes.

Objects are immutable under `matrix/script-market/<namespace>/<script>/artwork/<sha256>.png`. Only the current digest is served through `/matrix-script-art/<script>.png` without authentication or redirects. Reset restores bundled artwork for Mining, Motherlode Mine and Woodcutting and removes the catalogue image flag for other listings. Reset leaves old objects private. Artwork changes are audited independently of release and grant actions.
