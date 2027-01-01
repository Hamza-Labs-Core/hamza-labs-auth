import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const generate = env => spawnSync(process.execPath,
  [fileURLToPath(new URL('./register-maktab.mjs', import.meta.url)), env], { encoding: 'utf8' });

test('unknown environments generate no SQL', () => {
  const result = generate('development');
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, '');
});

for (const env of ['qa', 'stage', 'production']) {
  test(`${env} stages only the three disabled regional clients and rejects collisions atomically`, () => {
    const result = generate(env);
    assert.equal(result.status, 0, result.stderr);
    const db = new DatabaseSync(':memory:');
    try {
      db.exec(`CREATE TABLE oauth_clients (
        id TEXT PRIMARY KEY, tenant_id TEXT, name TEXT, client_secret_hash TEXT,
        grant_types TEXT, scopes TEXT, redirect_uris TEXT, metadata TEXT,
        enabled INTEGER, created_at INTEGER, updated_at INTEGER, UNIQUE(tenant_id, name))`);
      // Windows PowerShell can strip embedded double quotes when SQL is
      // passed as a command argument. A damaged last row must abort all three.
      const lastRow = result.stdout.lastIndexOf('\n  (');
      assert.ok(lastRow > 0);
      const damaged = result.stdout.slice(0, lastRow) + result.stdout.slice(lastRow).replaceAll('"', '');
      assert.throws(() => db.exec(damaged), /malformed JSON/i);
      assert.equal(db.prepare('SELECT count(*) AS n FROM oauth_clients').get().n, 0);
      db.exec(result.stdout);
      const rows = db.prepare('SELECT * FROM oauth_clients').all();
      assert.equal(rows.length, 3);
      const seeds = JSON.parse(readFileSync(new URL(`../config/clients.${env}.json`, import.meta.url), 'utf8'))[env];
      for (const region of ['me', 'eu', 'us']) {
        const c = seeds.find(s => s.metadata?.app === 'maktab-web-' + region);
        const row = rows.find(r => r.id === c.id);
        assert.equal(row.tenant_id, 'default');
        assert.equal(row.name, c.name);
        assert.equal(row.enabled, 0);
        assert.equal(row.client_secret_hash, null);
        assert.deepEqual(JSON.parse(row.redirect_uris), c.redirectUris);
        assert.deepEqual(JSON.parse(row.metadata), c.metadata);
        assert.deepEqual(JSON.parse(row.scopes), c.scopes);
        assert.deepEqual(JSON.parse(row.grant_types), c.grantTypes);
      }
      db.prepare('DELETE FROM oauth_clients WHERE id <> ?').run(rows[2].id);
      db.exec('UPDATE oauth_clients SET enabled = 1');
      assert.throws(() => db.exec(result.stdout), /UNIQUE constraint/);
      assert.deepEqual(db.prepare('SELECT enabled FROM oauth_clients').all().map(r => r.enabled), [1]);
    } finally {
      db.close();
    }
  });
}
