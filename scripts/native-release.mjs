import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const env = process.env;
assert.equal(env.GITHUB_REF, 'refs/heads/main');
for (const ref of ['HEAD', 'origin/main']) assert.equal(git('rev-parse', ref), env.GITHUB_SHA, 'Release current main only');

const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const newer = (version, last) => version.localeCompare(last, 'en', { numeric: true }) > 0;
for (const [app, file] of [['desktop', 'apps/desktop/package.json'], ['mobile', 'apps/mobile/app.json']]) {
  if (env[app.toUpperCase() + '_RELEASE_ENABLED'] !== 'true') continue;
  function read(ref) {
    const manifest = JSON.parse(git('show', ref + ':' + file));
    const version = app === 'mobile' ? manifest.expo.version : manifest.version;
    assert.match(version, semver, 'Use a stable x.y.z version in ' + file);
    return version;
  }
  const version = read('HEAD');
  if (env.GITHUB_EVENT_NAME === 'push') {
    assert.match(env.BEFORE, /^[0-9a-f]{40}$/);
    if (/^0+$/.test(env.BEFORE)) continue; // Dispatch the first release explicitly.
    if (git('ls-tree', env.BEFORE, '--', file) && !newer(version, read(env.BEFORE))) continue;
  }
  const prefix = app + '-v';
  const released = git('tag', '--list', prefix + '*').split('\n').map(tag => tag.slice(prefix.length));
  if (released.some(last => semver.test(last) && !newer(version, last))) continue;
  appendFileSync(env.GITHUB_OUTPUT, app + '=' + prefix + version + '\n');
}
