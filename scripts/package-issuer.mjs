// Run in the pinned upstream apps/auth directory after Wrangler's dry run.
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
const config = JSON.parse(readFileSync('wrangler.hamza.json', 'utf8'));
if (config.name !== 'hamza-labs-auth-qa' || config.main !== 'src/index.ts' ||
    config.assets?.directory !== './public') throw Error('Unexpected QA issuer configuration');

const bundle = readFileSync(join(out, 'index.js'), 'utf8');
for (const env of ['qa', 'stage', 'production']) {
  const seeds = JSON.parse(readFileSync(new URL(`../config/clients.${env}.json`, import.meta.url), 'utf8'));
  for (const client of seeds[env].filter(c => c.metadata?.app?.startsWith('maktab-web-'))) {
    if (!bundle.includes(client.id)) throw Error(`Bundle missing ${client.name}`);
  }
}

cpSync('public', join(out, 'public'), { recursive: true });
config.main = 'index.js';
config.no_bundle = true;
writeFileSync(join(out, 'wrangler.json'), JSON.stringify(config, null, 2) + '\n');
