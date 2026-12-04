// Zero-dependency checks for the deployment repo: the brand, the theme package and the
// environment config are complete, consistent and free of anything that belongs elsewhere.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const problems = [];
const need = (ok, msg) => { if (!ok) problems.push(msg); };
const HEX = /^#[0-9a-f]{6}$/i;

// Brand: every field Auth's Brand type has (packages/ui/src/brand/types.ts in AlUmmahNowAuth).
const brand = read('brand/brand.json');
need(/^[a-z0-9]+$/.test(brand.id), 'brand.id: lowercase letters and digits');
for (const l of ['en', 'ar']) need(typeof brand.name?.[l] === 'string' && brand.name[l].trim(), `brand.name.${l} is missing`);
need(/^an? /.test(brand.nameWithArticle?.en ?? ''), 'brand.nameWithArticle.en starts with "a " or "an "');
for (const k of ['url', 'emailLogoUrl']) need(/^https:\/\/[^\s]+$/.test(brand.site?.[k] ?? ''), `brand.site.${k}: an https URL`);
need(/^[a-z0-9-]+$/.test(brand.fileSlug ?? ''), 'brand.fileSlug: lowercase, digits, dashes');
need(/^[^<>]+ <[^@\s]+@hamzalabs\.dev>$/.test(brand.email?.from ?? ''), 'brand.email.from: "Name <address@hamzalabs.dev>"');
need(/^[^@\s]+@hamzalabs\.dev$/.test(brand.email?.support ?? ''), 'brand.email.support: an @hamzalabs.dev address');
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

// Nothing that looks like a key or token is committed.
const walk = (d) => readdirSync(d).flatMap((n) => (n === '.git' || n === 'node_modules' ? [] : statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
for (const f of walk(root)) {
  if (/\.(png|ico|webp)$/.test(f)) continue;
  const t = readFileSync(f, 'utf8');
  need(!/(re_[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{30,}|"secret"\s*:\s*"[^"]{8,})/.test(t), `${f.slice(root.length)} looks like it holds a secret`);
}

for (const p of problems) console.error(`FAIL ${p}`);
if (problems.length) process.exit(1);
console.log('ok   brand, theme package and environments are complete');
