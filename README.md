# Constructive Studio

Open-source "use your data" database admin studio built on Constructive Workspace plugins and published `@constructive-io/sheets`, `@constructive-io/ui`, `@constructive-io/data`, `@constructive-forms/builder`, `@constructive-workspace/assistant`, and `@constructive-workspace/page-context`.

![Constructive Studio — Light Mode](docs/screenshots/desktop-light.png)

![Constructive Studio — Dark Mode](docs/screenshots/desktop-dark.png)

## Data Core & Workspace Assistant

Constructive Studio focuses strictly on everyday data workflows and keeps schema engineering and infrastructure admin screens (`sites`, `apis`) out of the default app:

- **Tables** — Spreadsheet grid (`@constructive-io/sheets`) over Constructive `_meta` tenant tables (`@constructive-io/data` 2026-07 contract), with peeking CardStack Record cards, rich media cells, filters, sorting, and CSV import/upsert.
- **Forms** — Per-table Form Builder (`@constructive-forms/builder`) wired with `createSitePageFormAdapter` to save and publish versioned form pages at `/forms/<slug>`, including Storage-backed Markdown image uploads and relation pickers.
- **Files** — Dedicated Storage Browser (`@constructive-workspace/plugin-storage`) and wide File Picker CardStack drawer (`FilePickerDrawer`) with drag-and-drop directly onto spreadsheet cells.
- **Assistant** — Collapsible `agentic-kit` chat panel (`@constructive-workspace/assistant` + `@constructive-workspace/page-context`, `⇧⌘A`) that reads live table, form, file, and CardStack context and executes typed actions under the signed-in user's RLS with confirmation for bulk and destructive writes.
- **Settings** — Theme Picker (Light / Dark / System + color presets), table display preferences, and workspace account / connection management.

## Quick Start (Zero-Config Demo Mode)

When `VITE_CONSTRUCTIVE_API_URL` is not configured, Constructive Studio launches immediately in local demo mode with sample tables, media buckets, and local form publishing:

```bash
pnpm install
pnpm dev
```

## Connecting to a Live Constructive Backend

Copy `.env.example` to `.env.local` and configure your Constructive GraphQL endpoint, or click **Connect** in the toolbar to sign in interactively:

```bash
cp .env.example .env.local
```

| Variable | Description |
| --- | --- |
| `VITE_CONSTRUCTIVE_API_URL` | Constructive GraphQL endpoint. Tenant tables load from `_meta` with no hand-written GraphQL. |
| `VITE_CONSTRUCTIVE_STORAGE_URL` | Dedicated Storage API GraphQL endpoint (auto-discovered when omitted; never falls back to the main data API). |
| `VITE_CONSTRUCTIVE_DATABASE_ID` | Optional default database UUID. |
| `VITE_CONSTRUCTIVE_SITE_ID` | Optional Constructive Site UUID for `/forms/<slug>` publishing via the generated SDK. |
| `VITE_CONSTRUCTIVE_SITE_ORIGIN` | Optional public site origin for form share links. |

## Desktop App (macOS)

Constructive Studio can also be built and packaged as a native Electron desktop application (`.dmg` and `.zip`, signed and notarized on tagged releases via `.github/workflows/release.yml`). See [docs/releasing.md](docs/releasing.md) for signing secrets and release steps.

## Scripts

```bash
pnpm dev              # Start local Vite dev server (web)
pnpm typecheck        # Strict TypeScript check
pnpm test             # Run Vitest suite
pnpm build            # Production web build
pnpm preview          # Preview production web bundle
pnpm desktop:build    # Build web bundle + Electron main/preload
pnpm desktop:start    # Build and launch the Electron desktop app
pnpm desktop:package  # Package the desktop app (.app / Linux bundle)
pnpm desktop:make     # Build distributable macOS DMG and ZIP
pnpm release          # Tag and push v<version> to trigger a signed macOS release
```

## License

[MIT](LICENSE)
