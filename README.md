# Hamza Labs Auth

[![CI](https://github.com/Hamza-Labs-Core/hamza-labs-auth/actions/workflows/ci.yml/badge.svg)](https://github.com/Hamza-Labs-Core/hamza-labs-auth/actions/workflows/ci.yml)

**One sign-in for Hamza Labs services, at [auth.hamzalabs.dev](https://auth.hamzalabs.dev).**

Hamza Labs Auth is a deployment of [Al Ummah Auth](https://github.com/Al-Ummah-Now/AlUmmahNowAuth). That is an
OpenID Connect identity provider on Cloudflare Workers, built on the
[openauth fork](https://github.com/Al-Ummah-Now/openauth). Al Ummah Auth is white-label: one codebase, one brand per
deployment. This repository holds only what makes the deployment Hamza Labs. It copies no source:
the Auth code comes in pinned by version, so a fix reaches both deployments with a version bump.

<p>
  <img src="docs/signin-dark.png" alt="Hamza Labs sign-in, dark" width="640">
  <img src="docs/signin-light-phone.png" alt="Hamza Labs sign-in, light, phone" width="180">
  <img src="docs/account-dark.png" alt="Hamza Labs account page, dark" width="640">
</p>

## What it is

| | |
|---|---|
| Issuer | `https://auth.hamzalabs.dev` (discovery at `/.well-known/openid-configuration`) |
| Users | Its own: own database, keys, sessions and passkeys (relying party `hamzalabs.dev`). Nothing is shared with Al Ummah Now. |
| Sign-in | Email and password, email codes, passkeys, device codes for apps. "Continue with Al Ummah Now" links the two kinds of account with the user's consent, and Al Ummah Now offers "Continue with Hamza Labs" the same way. |
| Email | `Hamza Labs <login@hamzalabs.dev>` |
| Clients | Tamma, CloudFlareCostMonitor, the Zajel admin, Daleel, Saqr, KeyAtlas and Maktab, added in that order |

## What is here

| Path | What it holds |
|---|---|
| `brand/brand.json` | Names (en, ar), site, email sender and support address, default theme, email palette. Its shape follows `Brand` in Al Ummah Auth's `packages/ui/src/brand/types.ts`. |
| `brand/theme/hamza-labs/` | The Hamza Labs theme package (format v1), in the hamzalabs.dev look: gold on near-black, Cinzel and Inter, gold glass buttons, and the helmet-and-swords picture behind sign-in (a sunlit one in light mode). Light and dark, for sign-in, profile, admin and email. |
| `config/environments.json` | Hosts, passkey relying party, and Worker, D1, KV and queue names and ids for QA, Stage and Production. No secrets. |
| `config/wrangler/*.{qa,stage,production}.json` | Wrangler configs for the four Workers across QA, Stage and Production (plain Worker secrets, no Secrets Store bindings). |
| `config/clients.{qa,stage,production}.json` | Extra OAuth clients per environment (Auth Admin QA/Stage, Tamma Desktop Web & Desktop, Maktab Web, Desktop & Mobile), no secrets. |
| `docs/SETUP.md` | Resources, DNS, secret names and the release flow. |
| `scripts/check.mjs` | CI: the brand, theme, environments, QA wrangler configs and QA clients are complete, and nothing secret is committed. |

## Status

- [x] Owner decisions: a separate deployment, this brand, two-way linking.
- [x] Al Ummah Auth reads every brand value from its brand config (`BRAND.*`) and supports build-time brand swap (`scripts/brand/apply.ts`) and clean D1 bootstrap (`scripts/brand/d1-bootstrap.ts`), with no behavior change for Al Ummah Now.
- [x] QA data resources created (2 D1, 4 KV, 3 queues + DLQs); QA wrangler configs and Tamma QA clients prepared.
- [x] First QA deploy (`auth.qa.hamzalabs.dev`) with Worker secrets, D1 bootstrap, smoke checks, and live Tamma Desktop Web + Desktop QA E2E verification (`desktop.qa.tamma.dev`).
- [x] Stage (`auth.stage.hamzalabs.dev`) and Production (`auth.hamzalabs.dev`) live (`11/11 ok`), with Prod Turnstile enforced and Tamma Desktop Web + Desktop production OIDC verified end-to-end (`desktop.tamma.dev`).
- [ ] Two-way account linking with Al Ummah Now (QA first).

## Develop

```bash
node scripts/check.mjs
```

## License

MIT. See [LICENSE](LICENSE).
