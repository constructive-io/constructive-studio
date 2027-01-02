# Releasing Constructive Studio

Constructive Studio uses the shared Electron release workflows in [`constructive-io/.github`](https://github.com/constructive-io/.github/blob/main/docs/electron-releases.md) under the `studio` app slug (`bundle_id`: `io.constructive.studio`).

- `.github/workflows/release.yml` calls `constructive-io/.github/.github/workflows/macos-electron-release.yml@main` on a `macos-15` runner to sign, notarize, verify `CFBundleIdentifier`, stage canonical artifacts, and create a draft GitHub Release titled `Constructive Studio v<version>`.
- `.github/workflows/publish-release-s3.yml` calls `constructive-io/.github/.github/workflows/publish-electron-release-s3.yml@main` when a GitHub Release is published (or via `workflow_dispatch`) to upload immutable versioned assets to `releases.constructive.zone` and refresh `studio/<channel>/darwin-arm64/latest/` pointers and CloudFront (`E2SR9R68HFPE5E`).

Canonical release artifacts uploaded to GitHub Releases and S3:

- `Constructive-Studio-<version>-darwin-arm64.dmg`
- `Constructive-Studio-<version>-darwin-arm64.zip`
- `SHA256SUMS.txt`

## Signing secrets and AWS OIDC

Ensure these Actions secrets are available to `constructive-io/constructive-studio` (as repository secrets or organization secrets granted to this repo) before pushing a release tag:

| Secret | Value |
| --- | --- |
| `MACOS_CERTIFICATE_P12_BASE64` | Base64 of the exported Developer ID Application `.p12`, including its private key |
| `MACOS_CERTIFICATE_PASSWORD` | Password used to export the `.p12` |
| `APPLE_API_KEY_P8_BASE64` | Base64 of the App Store Connect team API key `.p8` |
| `APPLE_API_KEY_ID` | App Store Connect API Key ID |
| `APPLE_API_ISSUER_ID` | App Store Connect Issuer ID |
| `APPLE_TEAM_ID` | 10-character Apple Developer Team ID on the signing certificate |

To encode either file on macOS, run `base64 -i path/to/file | tr -d '\n' | pbcopy` and paste into the corresponding secret.

Before publishing to S3/CloudFront, the IAM OIDC role `arn:aws:iam::998089564943:role/constructive-desktop-release-uploader` must allow `repo:constructive-io/constructive-studio:*` in its trust policy and grant S3 `PutObject` / `GetObject` / `ListBucket` on `releases.constructive.zone` for `studio/*` plus CloudFront `CreateInvalidation` on `E2SR9R68HFPE5E`.

## Make a test build

A test build does not publish a GitHub Release:

1. Open **Actions → Release** in GitHub.
2. Click **Run workflow**, choose the branch and channel (`stable` or `beta`).
3. Download the `studio-<sha>` artifact containing the `.dmg` and `.zip`.

## Publish a signed release

1. Update `version` in `package.json` and merge to `main` (non-prerelease versions publish to `stable`; `-prerelease` versions publish to `beta`).
2. On `main`, run `pnpm release` (creates and pushes `v<version>`).
3. Wait for the **Release** workflow to sign, notarize, verify, and upload the draft release (`Constructive Studio v<version>`).
4. Open **Releases** in GitHub, review the draft notes, and click **Publish release**.
5. Publishing triggers **Publish release to S3** automatically (or run it manually via **Actions → Publish release to S3** with a published tag).

## Build locally on macOS

```bash
pnpm install
pnpm desktop:make
```

Outputs are written to `out/make/dmg/arm64/` and `out/make/zip/darwin/arm64/`.
