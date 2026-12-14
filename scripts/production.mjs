import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { get } from './prod-smoke.mjs';

const env = process.env;
const sha = env.GITHUB_SHA;
const shared = ['packages/shared', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  '.npmrc', 'tsconfig.base.json', 'patches'];
const docker = ['Dockerfile', '.dockerignore', 'deploy/compose.yaml', 'scripts/deploy-compose.sh'];

export function targets(mode) {
  const web = { name: 'web', paths: ['apps/web', '.vercelignore'] };
  const server = { name: 'server', paths: ['apps/server', '.vercelignore'] };
  const cloud = { name: 'cloud', paths: ['apps/server', ...docker] };
  if (mode === 'vercel') return [server, web];
  if (mode === 'hybrid') return [cloud, web];
  if (mode === 'docker') return [{ name: 'cloud', paths: [...cloud.paths, 'apps/web'] }];
  throw new Error('Set PRODUCTION_TARGET to vercel, docker or hybrid.');
}

async function liveRevision(name) {
  if (name === 'web') return (await (await get(env.WEB_ORIGIN, '/release.txt')).text()).trim();
  return (await (await get(env.API_ORIGIN, '/api/health')).json()).revision;
}

export function changed(previous, current, paths) {
  // Only a successful comparison with the live revision can suppress a build.
  if (!/^[0-9a-f]{40}$/.test(previous)) return true;
  return spawnSync('git', ['diff', '--quiet', previous, current, '--', ...shared, ...paths]).status !== 0;
}

function deployVercel(name) {
  const project = env['VERCEL_' + name.toUpperCase() + '_PROJECT_ID'];
  assert.ok(env.VERCEL_TOKEN && env.VERCEL_ORG_ID && project, 'Missing Vercel configuration for ' + name);
  const args = ['--yes', 'vercel@65.17.0', 'deploy', '--prod', '--yes'];
  if (name === 'web') {
    mkdirSync('apps/web/public', { recursive: true });
    writeFileSync('apps/web/public/release.txt', sha + '\n');
  } else {
    args.push('--env', 'RELEASE_SHA=' + sha);
  }
  execFileSync('npx', args, {
    stdio: 'inherit',
    env: { ...env, VERCEL_PROJECT_ID: project, CLOUD_SSH_KEY: '' },
  });
}

if (import.meta.main) {
  assert.equal(env.GITHUB_REF, 'refs/heads/main');
  for (const ref of ['HEAD', 'origin/main']) {
    assert.equal(execFileSync('git', ['rev-parse', ref], { encoding: 'utf8' }).trim(), sha, 'Release current main only');
  }
  const services = targets(env.PRODUCTION_TARGET);
  for (const origin of [env.WEB_ORIGIN, env.API_ORIGIN]) {
    assert.ok(origin?.startsWith('https://') && new URL(origin).origin === origin, 'Use exact HTTPS origins');
  }
  assert.equal(env.API_ORIGIN === env.WEB_ORIGIN, env.PRODUCTION_TARGET === 'docker',
    'Use a single origin for Docker and separate web and API origins for split hosting');
  for (const { name, paths } of services) {
    const previous = await liveRevision(name).catch(() => undefined);
    if (env.FORCE_DEPLOY !== 'true' && !changed(previous, sha, paths)) {
      console.log(name + ' unchanged since ' + previous + ', skipping deploy');
      continue;
    }
    console.log('Deploying ' + name + ' at ' + sha);
    if (name === 'cloud') {
      execFileSync('bash', ['scripts/deploy-cloud.sh'], { stdio: 'inherit', env: { ...env, VERCEL_TOKEN: '' } });
    } else {
      deployVercel(name);
    }
    assert.equal(await liveRevision(name), sha, name + ' is not serving this release');
  }
}
