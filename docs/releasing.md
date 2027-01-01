# Releasing Constructive Studio

The workflow `.github/workflows/release.yml` builds the native macOS app for Apple silicon on a `macos-15` runner. Each build produces a drag-to-Applications `.dmg` and a `.zip`.

Tagged releases (`v*`) are signed with Developer ID Application, notarized with Apple, stapled, verified with `codesign`/`spctl`/`stapler`, and uploaded to a draft GitHub Release. Manual `workflow_dispatch` runs produce ad-hoc signed test builds uploaded as workflow artifacts.

## Signing secrets

Ensure these Actions secrets are available to `constructive-io/constructive-studio` (either as repository secrets or organization secrets granted to this repo) before pushing a release tag:

| Secret | Value |
| --- | --- |
| `MACOS_CERTIFICATE_P12_BASE64` | Base64 of the exported Developer ID Application `.p12`, including its private key |
| `MACOS_CERTIFICATE_PASSWORD` | Password used to export the `.p12` |
| `APPLE_API_KEY_P8_BASE64` | Base64 of the App Store Connect team API key `.p8` |
| `APPLE_API_KEY_ID` | App Store Connect API Key ID |
| `APPLE_API_ISSUER_ID` | App Store Connect Issuer ID |
| `APPLE_TEAM_ID` | 10-character Apple Developer Team ID on the signing certificate |

To encode either file on macOS, run `base64 -i path/to/file | tr -d '\n' | pbcopy` and paste into the corresponding secret.

## Make a test build

A test build does not publish a GitHub Release:

1. Open **Actions → Release** in GitHub.
2. Click **Run workflow** and select the branch.
3. Download the `constructive-studio-<sha>` artifact containing the `.dmg` and `.zip`.

## Publish a signed release

1. Update `version` in `package.json` and merge to `main`.
2. On `main`, run `pnpm release` (creates and pushes `v<version>`).
3. Wait for the **Release** workflow to sign, notarize, verify, and upload the draft release.
4. Open **Releases** in GitHub, review the draft notes, and click **Publish release**.

## Build locally on macOS

```bash
pnpm install
pnpm desktop:make
```

Outputs are written to `out/make/dmg/arm64/` and `out/make/zip/darwin/arm64/`.
