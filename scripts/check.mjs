// Zero-dependency checks for the deployment repo: the brand, the theme package, the
// environment config, the QA wrangler configs and the QA client seeds are complete,
// consistent and free of secrets or Al Ummah Now bindings.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const problems = [];
const need = (ok, msg) => { if (!ok) problems.push(msg); };
const HEX = /^#[0-9a-f]{6}$/i;
const HTTPS = /^https:\/\/[^\s]+$/;

// Brand: every field Auth's Brand type has (packages/ui/src/brand/types.ts in AlUmmahNowAuth).
const brand = read('brand/brand.json');
need(/^[a-z0-9]+$/.test(brand.id), 'brand.id: lowercase letters and digits');
for (const l of ['en', 'ar']) need(typeof brand.name?.[l] === 'string' && brand.name[l].trim(), `brand.name.${l} is missing`);
need(/^an? /.test(brand.nameWithArticle?.en ?? ''), 'brand.nameWithArticle.en starts with "a " or "an "');
need(typeof brand.nameWithLam?.ar === 'string' && brand.nameWithLam.ar.trim(), 'brand.nameWithLam.ar is missing');
for (const k of ['url', 'emailLogoUrl']) need(HTTPS.test(brand.site?.[k] ?? ''), `brand.site.${k}: an https URL`);
need(/^[a-z0-9-]+$/.test(brand.fileSlug ?? ''), 'brand.fileSlug: lowercase, digits, dashes');
need(/^[^<>]+ <[^@\s]+@hamzalabs\.dev>$/.test(brand.email?.from ?? ''), 'brand.email.from: "Name <address@hamzalabs.dev>"');
need(/^[^@\s]+@hamzalabs\.dev$/.test(brand.email?.support ?? ''), 'brand.email.support: an @hamzalabs.dev address');

// Brand hosts, clients, roles, services
need(brand.hosts?.zone === 'hamzalabs.dev', 'brand.hosts.zone must be hamzalabs.dev');
for (const k of ['issuer', 'profile', 'admin']) {
  for (const env of ['production', 'stage', 'qa']) {
    need(HTTPS.test(brand.hosts?.auth?.[k]?.[env] ?? ''), `brand.hosts.auth.${k}.${env}: https URL`);
  }
}
need(brand.hosts?.e2eEmailDomain === 'e2e.hamzalabs.dev', 'brand.hosts.e2eEmailDomain must be e2e.hamzalabs.dev');
for (const k of ['profile', 'admin']) need(typeof brand.clients?.[k] === 'string' && brand.clients[k].length > 0, `brand.clients.${k} missing`);
for (const k of ['confidential', 'pkceRequired', 'adminNative', 'nativePasskey', 'ageBand']) {
  need(Array.isArray(brand.clients?.[k]), `brand.clients.${k} must be an array`);
}
need(Array.isArray(brand.roles?.staff) && brand.roles.staff.length > 0, 'brand.roles.staff must be non-empty');
for (const k of ['errorsIngest', 'sitesRegistry', 'videosErase', 'frontChannelLogout', 'invites']) {
  need(typeof brand.services?.[k] === 'boolean', `brand.services.${k} must be boolean`);
}

const pal = brand.theme?.email ?? {};
for (const s of ['light', 'dark']) {
  for (const k of ['page', 'card', 'text', 'soft', 'line', 'link', 'button', 'buttonText', 'codeBg', 'codeLine', 'codeText', 'accent', 'warnBg', 'warnLine']) {
    need(HEX.test(pal[s]?.[k] ?? ''), `brand.theme.email.${s}.${k}: #rrggbb`);
  }
}
for (const k of ['header', 'headerText', 'lantern']) need(HEX.test(pal[k] ?? ''), `brand.theme.email.${k}: #rrggbb`);

// Theme package: the default theme exists, names itself, and every asset it names is here.
const id = brand.theme?.defaultThemeId;
const dir = `brand/theme/${id}`;
need(existsSync(join(root, dir, 'theme.json')), `${dir}/theme.json is missing`);
if (existsSync(join(root, dir, 'theme.json'))) {
  const theme = read(`${dir}/theme.json`);
  need(theme.id === id, `theme id "${theme.id}" must be "${id}"`);
  need(theme.format === 'alummahnow.theme-package' && theme.formatVersion === 1, 'theme: package format v1');
  for (const s of ['light', 'dark']) need(theme.tokens?.color?.[s], `theme: tokens.color.${s} is missing`);
  const text = JSON.stringify(theme);
  for (const m of text.matchAll(/"(assets\/[^"]+)"/g)) need(existsSync(join(root, dir, m[1])), `theme names ${m[1]}, which is not in ${dir}`);
  need(!/al ?ummah ?now|الأمة الآن|alummahnow\./i.test(text.replace(/alummahnow\.theme-package|AlUmmahNowAuth\/main\/packages/g, '')), 'theme: no Al Ummah Now names or hosts');
}

// Environments: hosts on hamzalabs.dev only, issuer = auth.<…>.
const envs = read('config/environments.json');
for (const [name, e] of Object.entries(envs)) {
  if (name.startsWith('$') || name === 'auth') continue;
  for (const k of ['issuer', 'profile', 'admin']) need(/^https:\/\/[a-z0-9.-]+\.hamzalabs\.dev$/.test(e[k] ?? ''), `${name}.${k}: https host on hamzalabs.dev`);
  need(new URL(e.issuer).hostname.startsWith('auth.'), `${name}.issuer: auth.<…>`);
  need(e.issuer && new URL(e.issuer).hostname.endsWith(e.passkeyRpId), `${name}.passkeyRpId must be a suffix of the issuer host`);
}

// Wrangler configs per environment: match environments.json ids, use plain Worker secrets (no Secrets Store), no Al Ummah Now hosts.
for (const envName of ['qa', 'stage', 'production']) {
  const envCfg = envs[envName];
  need(Boolean(envCfg?.ids), `environments.${envName}.ids is missing`);
  if (!envCfg?.ids) continue;
  const wranglerFiles = [
    [`config/wrangler/auth.${envName}.json`, envCfg.workers.auth, new URL(envCfg.issuer).hostname],
    [`config/wrangler/profile.${envName}.json`, envCfg.workers.profile, new URL(envCfg.profile).hostname],
    [`config/wrangler/admin.${envName}.json`, envCfg.workers.admin, new URL(envCfg.admin).hostname],
    [`config/wrangler/audit-consumer.${envName}.json`, envCfg.workers.auditConsumer, null],
  ];
  for (const [file, expectedName, expectedHost] of wranglerFiles) {
    need(existsSync(join(root, file)), `${file} is missing`);
    if (!existsSync(join(root, file))) continue;
    const cfg = read(file);
    const raw = readFileSync(join(root, file), 'utf8');
    need(cfg.name === expectedName, `${file}: name "${cfg.name}" must be "${expectedName}"`);
    need(!cfg.secrets_store_secrets, `${file}: must use plain Worker secrets, not secrets_store_secrets`);
    need(!/alummahnow/i.test(raw), `${file}: must not reference alummahnow`);
    if (envName === 'production') {
      need(!cfg.vars?.E2E_RUN_USERS && !cfg.vars?.E2E_DISPOSABLE_DELETE, `${file}: production must not enable E2E flags`);
    }
    if (expectedHost) {
      need(cfg.routes?.some((r) => r.pattern === expectedHost && r.custom_domain === true), `${file}: missing custom_domain route for ${expectedHost}`);
    }
    for (const kv of cfg.kv_namespaces ?? []) {
      need(envCfg.ids.kv[kv.binding] === kv.id, `${file}: KV ${kv.binding} id does not match config/environments.json`);
    }
    for (const d1 of cfg.d1_databases ?? []) {
      need(envCfg.ids.d1[d1.database_name] === d1.database_id, `${file}: D1 ${d1.database_name} id does not match config/environments.json`);
    }
  }
}

// Client seeds per environment: valid structure, no secrets.
const ids = new Set([brand.clients.profile, brand.clients.admin]);
const sameSet = (actual, expected) => Array.isArray(actual) && actual.length === expected.length &&
  expected.every(value => actual.includes(value));
for (const [envName, minCount] of [['qa', 3], ['stage', 1], ['production', 2]]) {
  const file = `config/clients.${envName}.json`;
  need(existsSync(join(root, file)), `${file} is missing`);
  if (!existsSync(join(root, file))) continue;
  const list = read(file)[envName];
  need(Array.isArray(list) && list.length >= minCount, `${file}: expected at least ${minCount} client(s)`);
  const names = new Set();
  const hooks = read(`config/wrangler/auth.${envName}.json`).vars.ACCOUNT_EVENT_WEBHOOK_URLS;
  // The regional servers do not serve the event endpoint yet. Change this
  // alongside the receiver rollout, one tested origin at a time.
  need(!hooks?.includes('.maktab.'), `${file}: Maktab event delivery is not ready`);
  const suffix = envName === 'production' ? '' : `.${envName}`;
  const web = list.filter(c => /^maktab-web(?:-|$)/.test(c.metadata?.app));
  need(web.length === 3, `${file}: expected three regional Maktab Web clients`);
  for (const region of ['me', 'eu', 'us']) {
    const app = `maktab-web-${region}`;
    const c = web.find(client => client.metadata.app === app);
    const label = `${file}: ${app}`;
    need(c, `${label} missing`);
    if (!c) continue;
    const origin = `https://${region}.maktab${suffix}.hamzalabs.dev`;
    need(c.metadata.env === envName && c.metadata.type === 'confidential', `${label} must be confidential in ${envName}`);
    need(c.metadata.pkce === 'required' && brand.clients.pkceRequired.includes(c.id), `${label} requires PKCE in the seed and brand`);
    need(sameSet(c.grantTypes, ['authorization_code', 'refresh_token', 'client_credentials']), `${label} has unexpected grants`);
    need(sameSet(c.scopes, ['openid', 'profile', 'email', 'account-events:receive']), `${label} has unexpected scopes`);
    need(sameSet(c.metadata.events?.types, ['account-disabled', 'account-enabled', 'account-purged', 'verification']),
      `${label} has unexpected event types`);
    need(c.redirectUris.length === 2 && ['/auth/callback', '/v1/live/callback'].every(path => c.redirectUris.includes(origin + path)),
      `${label} must use only its own two callbacks`);
    need(c.metadata.events?.uri === origin + '/auth/oidc/events', `${label} must receive events in its own region`);
  }
  for (const c of list ?? []) {
    need(!ids.has(c.id), `${file}: duplicate client ID ${c.id}`);
    ids.add(c.id);
    need(!names.has(c.name), `${file}: duplicate client name ${c.name}`);
    names.add(c.name);
    need(typeof c.id === 'string' && c.id.length > 0 && typeof c.name === 'string' && c.name.length > 0, `${file}: client requires id and name`);
    need(!('clientSecret' in c) && !('client_secret' in c), `${file}: client ${c.id} must not contain a secret`);
    if (c.metadata?.type === 'confidential') {
      need(brand.clients?.confidential?.includes(c.id), `${file}: confidential client ${c.id} must be listed in brand/brand.json clients.confidential`);
    }
    if (envName === 'production') {
      const allowNativeLoopback = c.metadata?.type === 'public' && c.metadata?.app === 'maktab-desktop';
      const isAllowedNativeLoopback = (u) => allowNativeLoopback && (u === 'http://127.0.0.1/oauth/callback' || u === 'http://[::1]/oauth/callback');
      need((c.redirectUris ?? []).every((u) => isAllowedNativeLoopback(u) || !/localhost|127\.0\.0\.1|\[::1\]/.test(u)), `${file}: production client ${c.id} must not allow localhost/loopback redirect`);
    }
  }
}

// Nothing that looks like a key or token is committed.
const walk = (d) => readdirSync(d).flatMap((n) => (n === '.git' || n === 'node_modules' ? [] : statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
for (const f of walk(root)) {
  if (/\.(png|ico|webp)$/.test(f)) continue;
  const t = readFileSync(f, 'utf8');
  need(!/(re_[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{30,}|"secret"\s*:\s*"[^"]{8,})/.test(t), `${f.slice(root.length)} looks like it holds a secret`);
}

for (const p of problems) console.error(`FAIL ${p}`);
if (problems.length) process.exit(1);
console.log('ok   brand, theme package, environments, Wrangler configs and client seeds are complete');
