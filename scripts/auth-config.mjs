// Render the same provider-free module as the environment root, without cloud access or a backend.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [environment, mode, ...extra] = process.argv.slice(2);
if (!['staging', 'production'].includes(environment) || ![undefined, '--example', '--sync'].includes(mode) || extra.length) {
  throw new Error('Usage: pnpm infra:auth staging|production [--example|--sync]');
}
const moduleDir = 'infra/modules/vertile-auth';
const input = mode === '--example' ? moduleDir + '/example.tfvars.json'
  : 'infra/environments/' + environment + '/auth.auto.tfvars.json';
const result = execFileSync('terraform', [
  '-chdir=' + moduleDir, 'console', '-no-color', '-var=environment=' + environment, '-var-file=' + resolve(input),
], { input: 'jsonencode(local.settings)\n', encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] });
const settings = JSON.parse(JSON.parse(result));
if (mode !== '--sync') {
  console.log(JSON.stringify(settings, null, 2));
} else {
  // Only update this environment's auth entries. Secret values belong to vertile-iac's private file.
  const manifest = JSON.parse(readFileSync('iac.json', 'utf8'));
  for (const app of ['web', 'server']) {
    const { variables } = manifest.env.metadata[app] ??= { variables: [] };
    const entries = { ...settings[app] };
    if (app === 'server') for (const key of settings.server_secret_names) entries[key] = null;
    for (const [key, value] of Object.entries(entries)) {
      const encrypted = value === null;
      let entry = variables.find(v => v.key === key);
      if (!entry) {
        entry = { key, example: '', encrypted, browser: false, includeEnv: [] };
        variables.push(entry);
      }
      if (entry.encrypted !== encrypted || entry.browser || 'value' in entry || !Array.isArray(entry.includeEnv)) {
        throw new Error('Review conflicting env metadata for ' + app + '.' + key);
      }
      if (!entry.includeEnv.includes(environment)) entry.includeEnv.push(environment);
      if (!encrypted) (entry.values ??= {})[environment] = value;
    }
  }
  writeFileSync('iac.json', JSON.stringify(manifest, null, 2) + '\n');
  console.log('Updated iac.json for ' + environment + '. Review the diff and run pnpm iac:scaffold.');
}
