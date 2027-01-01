import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const git = (...args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch {
    fail(`git ${args.join(' ')} failed.`);
  }
};

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const tag = `v${version}`;

if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'main') fail('Switch to main before you release.');
if (git('status', '--porcelain')) fail('Commit or stash your changes before you release.');

git('fetch', 'origin', 'main', '--tags');
if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main'))
  fail('Pull main so it matches origin/main.');
if (git('tag', '--list', tag)) fail(`Tag ${tag} exists. Set a new version in package.json.`);

git('tag', tag);
git('push', 'origin', tag);
console.log(`Pushed ${tag}. The Release workflow now builds a draft release.`);
