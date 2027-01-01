import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { MAC_ENTITLEMENTS_PATH, macReleaseSigning } from '../../../forge.signing.ts';

const script = path.resolve(import.meta.dirname, '../../../scripts/macos-release-signing.sh');
const team = 'ABCDE12345';
const identity = 'A'.repeat(40);
const originalKeychains = [
  '/Users/runner/Library/Keychains/login keychain-db',
  '/Library/Keychains/System.keychain',
];

function calls(log: string): string[][] {
  const found: string[][] = [];
  let current: string[] | null = null;
  for (const line of log.split('\n')) {
    if (line === 'CALL') current = [];
    else if (line === 'END' && current) {
      found.push(current);
      current = null;
    } else if (current) current.push(line);
  }
  return found;
}

function searchList(recorded: string[][]): string[] | undefined {
  const set = recorded.find((args) => args[0] === 'list-keychains' && args.includes('-s'));
  if (!set) return undefined;
  return set.slice(set.indexOf('-s') + 1);
}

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

describe('macos-release-signing.sh', () => {
  it('puts the signing keychain on the user search list and restores it on cleanup', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'macos-signing-'));
    const bin = path.join(root, 'bin');
    const runnerTemp = path.join(root, 'runner');
    const githubEnv = path.join(root, 'github.env');
    const securityLog = path.join(root, 'security.log');
    mkdirSync(bin);
    mkdirSync(runnerTemp);
    writeFileSync(githubEnv, '');

    writeFileSync(
      path.join(bin, 'security'),
      `#!/bin/sh
{
  echo CALL
  for arg in "$@"; do
    printf '%s\\n' "$arg"
  done
  echo END
} >> "$SECURITY_LOG"
if [ "$1" = list-keychains ] && ! printf '%s\\n' "$@" | grep -qx -- -s; then
  printf '    "%s"\\n' ${originalKeychains.map((item) => `'${item}'`).join(' ')}
elif [ "$1" = create-keychain ]; then
  last=
  for arg in "$@"; do last=$arg; done
  : > "$last"
elif [ "$1" = find-identity ]; then
  printf '  1) ${identity} "Developer ID Application: Interweb, Inc. (${team})"\\n'
elif [ "$1" = import ]; then
  echo '1 identity imported.'
fi
`,
    );
    writeFileSync(
      path.join(bin, 'openssl'),
      `#!/bin/sh
if [ "$1" = rand ]; then
  echo 0123456789abcdef0123456789abcdef
  exit 0
fi
echo "unexpected openssl $*" >&2
exit 1
`,
    );
    writeFileSync(
      path.join(bin, 'base64'),
      `#!/bin/sh
cat >/dev/null
`,
    );
    for (const name of ['security', 'openssl', 'base64']) chmodSync(path.join(bin, name), 0o755);

    const env = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      SECURITY_LOG: securityLog,
      RUNNER_TEMP: runnerTemp,
      GITHUB_ENV: githubEnv,
      MACOS_CERTIFICATE_P12_BASE64: 'YQ==',
      MACOS_CERTIFICATE_PASSWORD: 'secret',
      APPLE_API_KEY_P8_BASE64: 'YQ==',
      APPLE_API_KEY_ID: 'KEYID',
      APPLE_API_ISSUER_ID: 'ISSUER',
      APPLE_TEAM_ID: team,
    };

    try {
      execFileSync('bash', [script, 'prepare'], { env, encoding: 'utf8' });
      const prepared = readFileSync(githubEnv, 'utf8');
      const signingDir = prepared.match(/^MACOS_SIGNING_DIR=(.*)$/m)?.[1];
      expect(signingDir).toBeTruthy();
      expect(prepared).toMatch(new RegExp(`^MACOS_SIGNING_IDENTITY=${identity}$`, 'm'));
      expect(readFileSync(path.join(signingDir!, 'user-keychains'), 'utf8')).toBe(
        `${originalKeychains.join('\n')}\n`,
      );

      const preparedCalls = calls(readFileSync(securityLog, 'utf8'));
      const keychain = path.join(signingDir!, 'release.keychain-db');
      expect(searchList(preparedCalls)).toEqual([keychain, ...originalKeychains]);

      writeFileSync(securityLog, '');
      execFileSync('bash', [script, 'cleanup'], {
        env: { ...env, MACOS_SIGNING_DIR: signingDir! },
        encoding: 'utf8',
      });
      const cleaned = calls(readFileSync(securityLog, 'utf8'));
      expect(searchList(cleaned)).toEqual(originalKeychains);
      expect(cleaned.map((args) => args[0])).toEqual(['list-keychains', 'delete-keychain']);
      expect(cleaned[1][1]).toBe(keychain);
      expect(() => readFileSync(signingDir!)).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
