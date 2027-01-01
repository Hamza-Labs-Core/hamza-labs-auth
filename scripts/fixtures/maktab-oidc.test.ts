// CI copies this fixture and the public QA client definitions into the pinned
// Worker's test directory. All requests go straight to its local fetch handler.
import { beforeAll, expect, it } from 'vitest';
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { base64url, createLocalJWKSet, jwtVerify, type JWTVerifyOptions } from 'jose';
import { hashClientSecret } from '@al-ummah-now/openauth';
import { ScryptHasher } from '@al-ummah-now/openauth/provider/password';
import { Storage } from '@al-ummah-now/openauth/storage/storage';
import worker from '../index';
import { signSet } from '../account-events/set';
import { D1UserService } from '../services/d1-user-service';
import { authStorage } from '../storage/auth-storage';
import { setupDatabase } from '../test-setup';
import seeds from './maktab-clients.json';

const local = 'http://localhost:3301';
const bindings = env as unknown as Env;
const userId = 'usr_maktab_regional';
const email = 'maktab-regional@example.com';
const password = crypto.randomUUID() + 'Ab!';
const clients = seeds.qa.filter(c => c.metadata.app?.startsWith('maktab-web-'));
type Client = (typeof clients)[number];
type Tokens = { id_token: string; access_token: string; refresh_token: string };
const secrets = new Map(clients.map(c => [c.id, crypto.randomUUID() as string]));
const digest = async (text: string) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

async function setPassword(address: string) {
  await Storage.set(authStorage(bindings), ['email', address, 'password'], await ScryptHasher().hash(password));
}

async function grantRole(id: string, role: string) {
  await bindings.AUTH_DB.prepare(`INSERT INTO rbac_user_roles (user_id, role_id, tenant_id, assigned_at, assigned_by)
    VALUES (?, ?, 'default', ?, 'test')`).bind(id, role, Date.now()).run();
}

async function addAccount(id: string, address: string) {
  await bindings.AUTH_DB.prepare(`INSERT INTO users (id, tenant_id, email, created_at, updated_at)
    VALUES (?, 'default', ?, ?, ?)`).bind(id, address, Date.now(), Date.now()).run();
  await grantRole(id, 'role_member');
  await setPassword(address);
}

beforeAll(async () => {
  expect(clients).toHaveLength(3);
  await setupDatabase();
  const now = Date.now();
  for (const [id, name] of [['role_member', 'Member'], ['role_regional_reviewer', 'Regional Reviewer']]) {
    await bindings.AUTH_DB.prepare(`INSERT OR IGNORE INTO rbac_roles
      (id, name, tenant_id, created_at, updated_at) VALUES (?, ?, 'default', ?, ?)`).bind(id, name, now, now).run();
  }
  for (const client of clients) {
    await bindings.AUTH_DB.prepare(`INSERT INTO oauth_clients
      (id, tenant_id, name, client_secret_hash, grant_types, scopes, redirect_uris, metadata, enabled, created_at, updated_at)
      VALUES (?, 'default', ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
      .bind(client.id, client.name, await hashClientSecret(secrets.get(client.id)!), JSON.stringify(client.grantTypes),
        JSON.stringify(client.scopes), JSON.stringify(client.redirectUris), JSON.stringify(client.metadata), now, now)
      .run();
  }
  // Give the event signer an independent account ID, never one copied from a token.
  await addAccount(userId, email);
});

/** A browser with its own cookies. Every request goes to the local Worker. */
function browser() {
  const jar = new Map<string, string>();
  return async function request(path: string, form?: Record<string, string>) {
    const url = new URL(path, local);
    expect(url.origin).toBe(local);
    const headers = new Headers({ host: url.host });
    if (jar.size) headers.set('cookie', [...jar].map(([k, v]) => k + '=' + v).join('; '));
    if (form) headers.set('content-type', 'application/x-www-form-urlencoded');
    const ctx = createExecutionContext();
    const res = await worker.fetch(new Request(url, {
      method: form ? 'POST' : 'GET', headers, redirect: 'manual',
      body: form ? new URLSearchParams(form).toString() : undefined,
    }), bindings, ctx);
    await waitOnExecutionContext(ctx);
    for (const cookie of res.headers.getSetCookie()) {
      const [pair] = cookie.split(';');
      const pos = pair.indexOf('=');
      if (pos < 1) continue;
      const key = pair.slice(0, pos);
      if (/max-age=0/i.test(cookie) || !pair.slice(pos + 1)) jar.delete(key);
      else jar.set(key, pair.slice(pos + 1));
    }
    return res;
  };
}

/** The client's server redeems a grant. It has no browser cookies. */
async function redeem(client: Client, grant: Record<string, string>) {
  const res = await browser()('/token', { ...grant, client_id: client.id, client_secret: secrets.get(client.id)! });
  expect(res.status).toBe(200);
  const tokens = await res.json<Tokens>();
  for (const key of ['id_token', 'access_token', 'refresh_token'] as const) expect(typeof tokens[key]).toBe('string');
  return tokens;
}

/** A new password authorization on the live callback, in a new browser. */
async function signIn(client: Client, address: string) {
  const request = browser();
  const callback = client.redirectUris.find(uri => uri.endsWith('/v1/live/callback'))!;
  const verifier = base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
  const nonce = crypto.randomUUID();
  const state = crypto.randomUUID();
  const start = await request('/authorize?' + new URLSearchParams({
    client_id: client.id, redirect_uri: callback, response_type: 'code', scope: 'openid',
    provider: 'password', state, nonce, max_age: '3600',
    code_challenge_method: 'S256', code_challenge: base64url.encode(await digest(verifier)),
  }));
  expect(start.status).toBe(302);
  const login = await request(start.headers.get('location')!, { email: address, password });
  expect(login.status).toBe(302);
  const returned = new URL(login.headers.get('location')!);
  expect(returned.origin + returned.pathname).toBe(callback);
  expect(returned.searchParams.get('state')).toBe(state);
  expect(returned.searchParams.get('iss')).toBe(local);
  expect(returned.searchParams.get('code')).toBeTruthy();
  const tokens = await redeem(client, {
    grant_type: 'authorization_code', code: returned.searchParams.get('code')!,
    code_verifier: verifier, redirect_uri: callback,
  });
  const verified = await verifyTokens(client, tokens);
  expect(verified.id.nonce).toBe(nonce);
  return { ...verified, tokens };
}

async function refresh(client: Client, previous: Tokens) {
  const tokens = await redeem(client, { grant_type: 'refresh_token', refresh_token: previous.refresh_token });
  return { ...await verifyTokens(client, tokens), tokens };
}

async function verifyRegional(client: Client, token: string, options: JWTVerifyOptions) {
  const keys = createLocalJWKSet(await (await browser()('/.well-known/jwks.json')).json());
  const verify = (audience: string) => jwtVerify(token, keys, {
    ...options, issuer: local, audience, algorithms: ['ES256'],
  });
  const verified = await verify(client.id);
  // JOSE also accepts an array containing the audience. Require this client alone.
  expect(verified.payload.aud).toBe(client.id);
  for (const other of clients) {
    if (other.id === client.id) continue;
    await expect(verify(other.id)).rejects.toMatchObject({
      code: 'ERR_JWT_CLAIM_VALIDATION_FAILED', claim: 'aud',
    });
  }
  return verified;
}

/** The ID and access token checks a regional server needs for any grant. */
async function verifyTokens(client: Client, tokens: Tokens) {
  const { payload: id, protectedHeader: idHeader } = await verifyRegional(client, tokens.id_token, {
    maxTokenAge: '5m',
    requiredClaims: ['sub', 'iat', 'exp', 'auth_time', 'sid', 'amr', 'azp', 'at_hash'],
  });
  expect(idHeader.typ).toBe('JWT');
  expect(id.azp).toBe(client.id);
  expect(id.amr).toContain('pwd');
  expect(id.sid).toEqual(expect.stringMatching(/.+/));
  expect(id.sub).toEqual(expect.stringMatching(/.+/));
  expect(id.sub).not.toContain('@');
  expect(id.at_hash).toBe(base64url.encode((await digest(tokens.access_token)).slice(0, 16)));
  expect(id).not.toHaveProperty('email');

  const { payload: access, protectedHeader: accessHeader } = await verifyRegional(client, tokens.access_token, {
    requiredClaims: ['sub', 'exp', 'mode', 'type', 'client_id', 'properties'],
  });
  // OpenAuth 1.7.1 signs access tokens as plain JWT, not RFC 9068 at+jwt. JOSE's typ
  // option ignores case and an application/ prefix, so compare the exact header.
  expect(accessHeader.typ).toBe('JWT');
  expect(access.mode).toBe('access');
  expect(access.type).toBe('user');
  expect(access.client_id).toBe(client.id);
  expect(access.sub).toBe(id.sub);
  const properties = access.properties as { id: string; email: string; roles: string[] };
  expect(id.sub).not.toBe(properties.id);
  return { id, access, properties };
}

for (const client of clients) {
  it(`binds the signed ID token to an account event for ${client.name} on the live callback`, async () => {
    const { access, properties } = await signIn(client, email);
    expect(properties.id).toBe(userId);

    // Use the Worker's signing storage directly. No queue, webhook or account change.
    const set = await signSet(authStorage(bindings), {
      issuer: local, clientId: client.id, userId, jti: crypto.randomUUID(), seq: 1,
      type: 'account-disabled', reason: 'deleted', at: Date.now(),
    });
    const { protectedHeader, payload: event } = await verifyRegional(client, set, {
      typ: 'secevent+jwt', requiredClaims: ['iat', 'jti', 'events', 'sub_id'],
    });
    expect(protectedHeader.typ).toBe('secevent+jwt');
    expect(event.events).toEqual({
      'https://schemas.openid.net/secevent/risc/event-type/account-disabled': { reason: 'deleted' },
    });
    expect(event.sub_id).toEqual({ format: 'iss_sub', iss: access.iss, sub: userId });
    expect(event).not.toHaveProperty('sub');
    expect(event).not.toHaveProperty('email');
    expect(JSON.stringify(event)).not.toContain('@');
  }, 20_000);
}

// These record what the pinned issuer does today. They do not endorse it: a failure
// after an OpenAuth change means the mapping rules in docs/SETUP.md need another look.
for (const client of clients) {
  it(`keeps the account ID but not the subject across email and role changes for ${client.name}`, async () => {
    const region = client.metadata.app!;
    const account = `usr_subject_${region}`;
    const oldEmail = `${region}-old@example.com`;
    const newEmail = `${region}-new@example.com`;
    await addAccount(account, oldEmail);

    // Unchanged account: a repeated authorization gives the same subject.
    const original = await signIn(client, oldEmail);
    expect(original.properties).toMatchObject({ id: account, email: oldEmail, roles: ['Member'] });
    const repeated = await signIn(client, oldEmail);
    expect(repeated.properties.id).toBe(account);
    expect(repeated.id.sub).toBe(original.id.sub);

    // Email change, through the same service the Worker uses.
    await new D1UserService({ db: bindings.AUTH_DB, adapter: {} as never })
      .updateUser('default', account, { email: newEmail });
    await setPassword(newEmail);

    // The old grant keeps its subject, session and sign-in time. Its email is stale.
    const afterEmail = await refresh(client, original.tokens);
    expect(afterEmail.id.sub).toBe(original.id.sub);
    expect(afterEmail.id.sid).toBe(original.id.sid);
    expect(afterEmail.id.auth_time).toBe(original.id.auth_time);
    expect(afterEmail.id).not.toHaveProperty('nonce');
    expect(afterEmail.properties).toMatchObject({ id: account, email: oldEmail });

    // A new authorization gives the same account a different subject.
    const renamed = await signIn(client, newEmail);
    expect(renamed.properties).toMatchObject({ id: account, email: newEmail });
    expect(renamed.id.sub).not.toBe(original.id.sub);

    // Role change: both grants get the new role and keep their own subjects.
    await grantRole(account, 'role_regional_reviewer');
    for (const [previous, subject] of [[afterEmail, original.id.sub], [renamed, renamed.id.sub]] as const) {
      const afterRole = await refresh(client, previous.tokens);
      expect(afterRole.properties.id).toBe(account);
      expect([...afterRole.properties.roles].sort()).toEqual(['Member', 'Regional Reviewer']);
      expect(afterRole.id.sub).toBe(subject);
    }
    const promoted = await signIn(client, newEmail);
    expect(promoted.properties.id).toBe(account);
    expect([...promoted.properties.roles].sort()).toEqual(['Member', 'Regional Reviewer']);
    expect([original.id.sub, renamed.id.sub]).not.toContain(promoted.id.sub);

    await bindings.AUTH_DB.prepare('DELETE FROM rbac_user_roles WHERE user_id = ? AND role_id = ?')
      .bind(account, 'role_regional_reviewer').run();

    // Refresh the promoted session before any new authorization. It loses the role
    // and keeps the subject it got while promoted.
    const afterRemoval = await refresh(client, promoted.tokens);
    expect(afterRemoval.properties).toMatchObject({ id: account, email: newEmail, roles: ['Member'] });
    expect(afterRemoval.id.sub).toBe(promoted.id.sub);
    expect(afterRemoval.id.sid).toBe(promoted.id.sid);

    // A new authorization brings back the subject from before the promotion.
    const demoted = await signIn(client, newEmail);
    expect(demoted.properties).toMatchObject({ id: account, roles: ['Member'] });
    expect(demoted.id.sub).toBe(renamed.id.sub);
    expect(demoted.id.sub).not.toBe(afterRemoval.id.sub);

    // Another account takes the released address. To a server that looks only at the
    // email or at an unknown subject, this would pass for the first account.
    const successor = `${account}_successor`;
    await addAccount(successor, oldEmail);
    const reused = await signIn(client, oldEmail);
    expect(reused.properties).toMatchObject({ id: successor, email: oldEmail });
    expect([original, renamed, promoted].map(s => s.id.sub)).not.toContain(reused.id.sub);
  }, 60_000);
}

it('gives one unchanged account the same subject at all three regional clients', async () => {
  const account = 'usr_subject_shared';
  const address = 'maktab-shared@example.com';
  await addAccount(account, address);
  const subjects = new Set<unknown>();
  for (const client of clients) {
    const session = await signIn(client, address);
    expect(session.properties.id).toBe(account);
    subjects.add(session.id.sub);
  }
  expect(subjects.size).toBe(1);
}, 30_000);
