import path from 'node:path';

import type { ForgeConfig } from '@electron-forge/shared-types';

type SigningConfig = Required<
  Pick<NonNullable<ForgeConfig['packagerConfig']>, 'osxSign' | 'osxNotarize'>
>;

const SIGNING_DIR = typeof __dirname === 'string' ? __dirname : import.meta.dirname;

export const MAC_ENTITLEMENTS_PATH = path.resolve(SIGNING_DIR, 'build', 'entitlements.mac.plist');

export function macReleaseSigning(env: NodeJS.ProcessEnv): SigningConfig | null {
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REF_TYPE !== 'tag') return null;

  const required = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`Missing ${name} for tagged macOS release signing`);
    return value;
  };

  return {
    osxSign: {
      identity: required('MACOS_SIGNING_IDENTITY'),
      keychain: required('MACOS_SIGNING_KEYCHAIN'),
      continueOnError: false,
      optionsForFile: () => ({
        hardenedRuntime: true,
        entitlements: MAC_ENTITLEMENTS_PATH,
        entitlementsInherit: MAC_ENTITLEMENTS_PATH,
      }),
    },
    osxNotarize: {
      appleApiKey: required('APPLE_API_KEY_PATH'),
      appleApiKeyId: required('APPLE_API_KEY_ID'),
      appleApiIssuer: required('APPLE_API_ISSUER_ID'),
    },
  };
}
