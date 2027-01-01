// Run in the pinned upstream apps/auth directory after Wrangler's dry run.
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
if (!out) throw Error('Usage: node package-issuer.mjs <wrangler output directory>');
const config = JSON.parse(readFileSync('wrangler.hamza.json', 'utf8'));
if (config.name !== 'hamza-labs-auth-qa' || config.main !== 'src/index.ts' ||
    config.assets?.directory !== './public') throw Error('Unexpected QA issuer configuration');

const bundle = readFileSync(join(out, 'index.js'), 'utf8');
const regional = new Set();
for (const env of ['qa', 'stage', 'production']) {
  const seeds = JSON.parse(readFileSync(new URL(`../config/clients.${env}.json`, import.meta.url), 'utf8'));
  for (const region of ['me', 'eu', 'us']) {
    const client = seeds[env].find(c => c.metadata?.app === `maktab-web-${region}`);
    if (!client?.id) throw Error(`Missing ${env} client for ${region}`);
    regional.add(client.id);
  }
}
if (regional.size !== 9) throw Error('Expected nine distinct regional client IDs');

// Existing registrations must retain both policies throughout the transition.
const legacy = [
  'd5f3e0f8-96bf-5421-8aa3-dfea26d18df1',
  '3da0623a-7bd1-5ca0-a090-22b3f7ab1e45',
  '66b47bf4-4fa4-5b6a-959b-57776c611b14',
];
// Inspect the literal brand arrays emitted by the pinned Wrangler build.
// Fail closed if the output format changes. Never execute the Worker in CI.
for (const policy of ['confidential', 'pkceRequired']) {
  const arrays = [...bundle.matchAll(/["']?\b(confidential|pkceRequired)["']?\s*:\s*\[([^\]]*)\]/g)]
    .filter(match => match[1] === policy)
    .map(match => new Set([...match[2].matchAll(/["']([0-9a-f-]{36})["']/g)].map(id => id[1])));
  if (!arrays.some(ids => [...regional, ...legacy].every(id => ids.has(id)))) {
    throw Error(`Bundled ${policy} policy missing Maktab Web client IDs`);
  }
}

cpSync('public', join(out, 'public'), { recursive: true });
config.main = 'index.js';
config.no_bundle = true;
writeFileSync(join(out, 'wrangler.json'), JSON.stringify(config, null, 2) + '\n');
