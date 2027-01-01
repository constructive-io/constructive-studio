import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { FuseV1Options, FuseVersion } from '@electron/fuses';
import { MakerDMG } from '@electron-forge/maker-dmg';
import { MakerZIP } from '@electron-forge/maker-zip';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { PublisherGitHub } from '@electron-forge/publisher-github';
import type { ForgeConfig } from '@electron-forge/shared-types';

import { macReleaseSigning } from './forge.signing.ts';

const ROOT_DIR = typeof __dirname === 'string' ? __dirname : import.meta.dirname;
const { version } = JSON.parse(readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')) as {
  version: string;
};

const APP_NAME = 'Constructive Studio';
const ICON_BASE = path.join(ROOT_DIR, 'assets', 'icon');
const signing = macReleaseSigning(process.env);

const ALLOWED_PACKAGED_PREFIXES = ['/dist', '/.vite/electron', '/assets'];

function shouldIgnorePackagedPath(filePath: string): boolean {
  if (filePath === '' || filePath === '/package.json' || filePath === '/.vite') {
    return false;
  }
  return !ALLOWED_PACKAGED_PREFIXES.some(
    (prefix) => filePath === prefix || filePath.startsWith(`${prefix}/`),
  );
}

const config: ForgeConfig = {
  packagerConfig: {
    ...signing,
    name: APP_NAME,
    appBundleId: 'io.constructive.studio',
    appCategoryType: 'public.app-category.developer-tools',
    icon: ICON_BASE,
    asar: true,
    prune: false,
    ignore: shouldIgnorePackagedPath,
    protocols: [{ name: APP_NAME, schemes: ['constructive-studio'] }],
  },
  hooks: {
    // The fuses plugin re-signs before the packager rewrites Info.plist, which leaves an invalid
    // ad-hoc seal that Gatekeeper reports as "damaged". Re-sign the finished bundle.
    postPackage: async (_config, { platform, outputPaths }) => {
      if (platform !== 'darwin' || signing) return;
      for (const outputPath of outputPaths) {
        const app = path.join(outputPath, `${APP_NAME}.app`);
        execFileSync('codesign', ['--sign', '-', '--force', '--deep', app]);
      }
    },
  },
  rebuildConfig: {},
  makers: [
    new MakerDMG({
      background: './assets/dmg-background.png',
      icon: `${ICON_BASE}.icns`,
      iconSize: 128,
      format: 'ULFO',
      contents: (opts) => [
        { x: 180, y: 190, type: 'file', path: opts.appPath },
        { x: 480, y: 190, type: 'link', path: '/Applications' },
      ],
      additionalDMGOptions: { window: { size: { width: 660, height: 400 } } },
    }),
    new MakerZIP({}, ['darwin']),
  ],
  publishers: [
    new PublisherGitHub({
      repository: { owner: 'constructive-io', name: 'constructive-studio' },
      draft: true,
      prerelease: version.includes('-'),
      generateReleaseNotes: true,
    }),
  ],
  plugins: [
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: false,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
