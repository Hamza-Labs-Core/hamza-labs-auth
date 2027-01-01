// Generate an insert-only migration for an existing Auth D1 database. An ID
// collision must fail instead of changing a client or resetting its secret.
import { readFileSync } from 'node:fs';

const env = process.argv[2];
if (!['qa', 'stage', 'production'].includes(env)) throw new Error('Expected qa, stage or production');
const seeds = JSON.parse(readFileSync(new URL(`../config/clients.${env}.json`, import.meta.url), 'utf8'));
const clients = seeds[env].filter(c => /^maktab-web-(me|eu|us)$/.test(c.metadata?.app));
if (clients.length !== 3 || new Set(clients.map(c => c.metadata.app)).size !== 3 ||
    clients.some(c => c.metadata.env !== env)) throw new Error('Check regional client seeds');
const quote = value => `'${value.replaceAll("'", "''")}'`;
// D1 stores these fields as TEXT. Validate at insertion so damage in transit
// (such as shell argument quoting) aborts the whole statement.
const json = value => `json(${quote(JSON.stringify(value))})`;
const rows = clients.map(c =>
  `(${quote(c.id)}, 'default', ${quote(c.name)}, NULL, ${json(c.grantTypes)}, ${json(c.scopes)}, ${json(c.redirectUris)}, ${json(c.metadata)}, 0, unixepoch() * 1000, unixepoch() * 1000)`
);
console.log(`INSERT INTO oauth_clients
  (id, tenant_id, name, client_secret_hash, grant_types, scopes, redirect_uris, metadata, enabled, created_at, updated_at)
VALUES
  ${rows.join(',\n  ')};`);
