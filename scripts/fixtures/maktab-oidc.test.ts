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
import { authStorage } from '../storage/auth-storage';
import { setupDatabase } from '../test-setup';
import seeds from './maktab-clients.json';

const local = 'http://localhost:3301';
const bindings = env as unknown as Env;
const userId = 'usr_maktab_regional';
const email = 'maktab-regional@example.com';
const password = crypto.randomUUID() + 'Ab!';
const clients = seeds.qa.filter(c => c.metadata.app?.startsWith('maktab-web-'));
const digest = async (text: string) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

beforeAll(async () => {
  expect(clients).toHaveLength(3);
  await setupDatabase();
  await bindings.AUTH_DB.prepare(`INSERT OR IGNORE INTO rbac_roles
    (id, name, tenant_id, created_at, updated_at) VALUES ('role_member', 'Member', 'default', ?, ?)`)
    .bind(Date.now(), Date.now()).run();
  // Give the event signer an independent account ID, never one copied from a token.
  await bindings.AUTH_DB.prepare(`INSERT INTO users (id, tenant_id, email, created_at, updated_at)
    VALUES (?, 'default', ?, ?, ?)`).bind(userId, email, Date.now(), Date.now()).run();
  await bindings.AUTH_DB.prepare(`INSERT INTO rbac_user_roles (user_id, role_id, tenant_id, assigned_at, assigned_by)
    VALUES (?, 'role_member', 'default', ?, 'test')`).bind(userId, Date.now()).run();
  await Storage.set(authStorage(bindings), ['email', email, 'password'], await ScryptHasher().hash(password));
});

for (const client of clients) {
  it(`binds the signed ID token to an account event for ${client.name} on the live callback`, async () => {
    const secret = crypto.randomUUID();
    const callback = client.redirectUris.find(uri => uri.endsWith('/v1/live/callback'))!;
    const now = Date.now();
    await bindings.AUTH_DB.prepare(`INSERT INTO oauth_clients
      (id, tenant_id, name, client_secret_hash, grant_types, scopes, redirect_uris, metadata, enabled, created_at, updated_at)
      VALUES (?, 'default', ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
      .bind(client.id, client.name, await hashClientSecret(secret), JSON.stringify(client.grantTypes),
        JSON.stringify(client.scopes), JSON.stringify(client.redirectUris), JSON.stringify(client.metadata), now, now)
      .run();

    const jar = new Map<string, string>();
    async function request(path: string, form?: Record<string, string>) {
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
    }

    const verifier = base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
    const nonce = crypto.randomUUID();
    const state = crypto.randomUUID();
    const start = await request('/authorize?' + new URLSearchParams({
      client_id: client.id, redirect_uri: callback, response_type: 'code', scope: 'openid',
      provider: 'password', state, nonce, max_age: '3600',
      code_challenge_method: 'S256', code_challenge: base64url.encode(await digest(verifier)),
    }));
    expect(start.status).toBe(302);
    const login = await request(start.headers.get('location')!, { email, password });
    expect(login.status).toBe(302);
    const returned = new URL(login.headers.get('location')!);
    expect(returned.origin + returned.pathname).toBe(callback);
    expect(returned.searchParams.get('state')).toBe(state);
    expect(returned.searchParams.get('iss')).toBe(local);
    expect(returned.searchParams.get('code')).toBeTruthy();
    jar.clear();
    const exchange = await request('/token', {
      grant_type: 'authorization_code', client_id: client.id, client_secret: secret,
      code: returned.searchParams.get('code')!, code_verifier: verifier, redirect_uri: callback,
    });
    expect(exchange.status).toBe(200);
    const tokens = await exchange.json<{ id_token: string; access_token: string }>();
    expect(typeof tokens.id_token).toBe('string');
    expect(typeof tokens.access_token).toBe('string');
    const keys = createLocalJWKSet(await (await request('/.well-known/jwks.json')).json());
    async function verifyRegional(token: string, options: JWTVerifyOptions) {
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

    const { payload, protectedHeader: idHeader } = await verifyRegional(tokens.id_token, {
      maxTokenAge: '5m',
      requiredClaims: ['sub', 'iat', 'exp', 'auth_time', 'sid', 'amr', 'nonce', 'azp', 'at_hash'],
    });
    expect(idHeader.typ).toBe('JWT');
    expect(payload.nonce).toBe(nonce);
    expect(payload.azp).toBe(client.id);
    expect(payload.amr).toContain('pwd');
    expect(payload.sid).toEqual(expect.stringMatching(/.+/));
    expect(payload.sub).toEqual(expect.stringMatching(/.+/));
    expect(payload.sub).not.toContain('@');
    expect(payload.sub).not.toBe(userId);
    expect(payload.at_hash).toBe(base64url.encode((await digest(tokens.access_token)).slice(0, 16)));
    expect(payload).not.toHaveProperty('email');

    const { payload: access, protectedHeader: accessHeader } = await verifyRegional(tokens.access_token, {
      requiredClaims: ['sub', 'exp', 'mode', 'type', 'client_id', 'properties'],
    });
    // OpenAuth 1.7.1 signs access tokens as plain JWT, not RFC 9068 at+jwt. JOSE's typ
    // option ignores case and an application/ prefix, so compare the exact header.
    expect(accessHeader.typ).toBe('JWT');
    expect(access.mode).toBe('access');
    expect(access.type).toBe('user');
    expect(access.client_id).toBe(client.id);
    expect(access.sub).toBe(payload.sub);
    expect(access.properties).toHaveProperty('id', userId);

    // Use the Worker's signing storage directly. No queue, webhook or account change.
    const set = await signSet(authStorage(bindings), {
      issuer: local, clientId: client.id, userId, jti: crypto.randomUUID(), seq: 1,
      type: 'account-disabled', reason: 'deleted', at: Date.now(),
    });
    const { protectedHeader, payload: event } = await verifyRegional(set, {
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
