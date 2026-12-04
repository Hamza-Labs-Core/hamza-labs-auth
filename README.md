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
</p>

## What it is

| | |
|---|---|
| Issuer | `https://auth.hamzalabs.dev` (discovery at `/.well-known/openid-configuration`) |
| Users | Its own: own database, keys, sessions and passkeys (relying party `hamzalabs.dev`). Nothing is shared with Al Ummah Now. |
| Sign-in | Email and password, email codes, passkeys, device codes for apps. "Continue with Al Ummah Now" links the two kinds of account with the user's consent, and Al Ummah Now offers "Continue with Hamza Labs" the same way. |
| Email | `Hamza Labs <login@hamzalabs.dev>` |
| Clients | Lawh, Tamma, CloudFlareCostMonitor, the Zajel admin, Daleel, Saqr and KeyAtlas, added in that order |

## What is here

| Path | What it holds |
|---|---|
| `brand/brand.json` | Names (en, ar), site, email sender and support address, default theme, email palette. Its shape follows `Brand` in Al Ummah Auth's `packages/ui/src/brand/types.ts`. |
| `brand/theme/hamza-labs/` | The Hamza Labs theme package (format v1): steel and gold on near-black, light and dark, for sign-in, profile, admin and email. |
| `config/environments.json` | Hosts, passkey relying party, and Worker, D1, KV and queue names for QA and production. No ids or secrets. |
| `docs/SETUP.md` | Resources, DNS, secret names and the release flow. |
| `scripts/check.mjs` | CI: the brand, theme and environments are complete, and nothing secret is committed. |

## Status

- [x] Owner decisions: a separate deployment, this brand, two-way linking.
- [ ] Al Ummah Auth reads every brand value from its brand config. This is in progress as a stack of PRs, and Al Ummah Now's output does not change.
- [ ] Al Ummah Auth publishes deployable packages, and this repo pins a version.
- [ ] QA: resources, `auth.qa.hamzalabs.dev`, first clients.
- [ ] Production, then linking with Al Ummah Now (QA first).

## Develop

```bash
node scripts/check.mjs
```

## License

MIT. See [LICENSE](LICENSE).
