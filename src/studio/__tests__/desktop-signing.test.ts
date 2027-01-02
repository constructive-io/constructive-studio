import { describe, expect, it } from 'vitest';

import forgeConfig from '../../../forge.config.ts';
import { MAC_ENTITLEMENTS_PATH, macReleaseSigning } from '../../../forge.signing.ts';

const identity = 'A'.repeat(40);

describe('macReleaseSigning', () => {
  it('returns null outside tagged GitHub Actions builds', () => {
    expect(macReleaseSigning({})).toBeNull();
    expect(macReleaseSigning({ GITHUB_ACTIONS: 'true', GITHUB_REF_TYPE: 'branch' })).toBeNull();
  });

  it('builds osxSign and osxNotarize config for tagged GitHub Actions builds', () => {
    const cfg = macReleaseSigning({
      GITHUB_ACTIONS: 'true',
      GITHUB_REF_TYPE: 'tag',
      MACOS_SIGNING_IDENTITY: identity,
      MACOS_SIGNING_KEYCHAIN: '/tmp/release.keychain-db',
      APPLE_API_KEY_PATH: '/tmp/notary-key.p8',
      APPLE_API_KEY_ID: 'KEYID',
      APPLE_API_ISSUER_ID: 'ISSUER',
    });

    expect(cfg).not.toBeNull();
    expect(cfg?.osxSign).toMatchObject({
      identity,
      keychain: '/tmp/release.keychain-db',
      continueOnError: false,
    });
    expect(cfg?.osxNotarize).toEqual({
      appleApiKey: '/tmp/notary-key.p8',
      appleApiKeyId: 'KEYID',
      appleApiIssuer: 'ISSUER',
    });
    expect(MAC_ENTITLEMENTS_PATH.endsWith('build/entitlements.mac.plist')).toBe(true);
  });

  it('throws when required signing variables are missing on a tag', () => {
    expect(() =>
      macReleaseSigning({
        GITHUB_ACTIONS: 'true',
        GITHUB_REF_TYPE: 'tag',
      }),
    ).toThrow(/MACOS_SIGNING_IDENTITY/);
  });
});

describe('forge.config.ts', () => {
  it('aligns app name and bundle ID with constructive-io/.github electron-apps.json', () => {
    expect(forgeConfig.packagerConfig?.name).toBe('Constructive Studio');
    expect(forgeConfig.packagerConfig?.appBundleId).toBe('io.constructive.studio');
  });
});
