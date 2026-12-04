# Setup

Nothing here is created until the step before it is done. Names only: secret values never go in this repo,
an issue or a PR.

## Cloudflare

Hamza Labs Auth runs in the same Cloudflare account as Lawh, which serves `lawh.hamzalabs.dev`. The
`hamzalabs.dev` zone is there too, so each host is a plain Workers custom domain and needs no Cloudflare for SaaS.

| Kind | QA | Production |
|---|---|---|
| Workers | `hamza-labs-auth-qa`, `hamza-labs-auth-admin-qa`, `hamza-labs-profile-qa`, `hamza-labs-audit-consumer-qa` | the same names without `-qa` |
| Hosts | `auth.qa.hamzalabs.dev`, `account.qa.hamzalabs.dev`, `admin.auth.qa.hamzalabs.dev` | `auth.hamzalabs.dev`, `account.hamzalabs.dev`, `admin.auth.hamzalabs.dev` |
| D1 | `hamza-labs-auth-d1-qa`, `hamza-labs-audit-d1-qa` | `hamza-labs-auth-d1`, `hamza-labs-audit-d1` |
| KV | `APP_CONFIG`, `AUTH_STORAGE`, `TOKEN_REVOCATIONS`, `AUTH_THEMES` (one set each) | the same |
| Queues | `hamza-labs-audit-events-qa`, `hamza-labs-moderation-actions-qa`, `hamza-labs-account-events-qa`, plus dead-letter queues | the same names without `-qa` |
| Secrets Store | `hamza-labs-auth-secrets` | the same store, prod names |

## Secret names

Worker: `RESEND_API_KEY`, `KEY_ENCRYPTION_MASTER_KEY`, `SESSION_SECRET`, `PROFILE_DATA_KEY`, `CLIENT_SECRET_SALT`,
`INTERNAL_API_KEY`, `TURNSTILE_SECRET`, `BOT_BYPASS_SECRET`, `AUDIT_WEBHOOK_SECRET`, `ADMIN_CLIENT_SECRET`,
`E2E_CODE_SINK_SECRET` (QA only), `TEST_PROMOTE_SECRET` (QA only).

Linking: `AUN_LINK_CLIENT_SECRET` holds Hamza Labs Auth's client secret at Al Ummah Auth. Al Ummah Auth keeps
`HL_LINK_CLIENT_SECRET` for the reverse direction.

CI: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. A package-read token is needed only if GitHub can't grant this
repository Actions access to the `@al-ummah-now` packages across organizations.

## Email (Resend)

Add `hamzalabs.dev` as a Resend domain. Its DKIM record (`resend._domainkey`) and its `send.hamzalabs.dev` MX and SPF
records sit beside the Proton Mail records and don't change them.

## Release flow (planned)

1. Al Ummah Auth publishes a version.
2. A PR here bumps the pinned version. CI checks the brand and builds the Workers with this brand.
3. Merging deploys QA, then production after the release checks pass. This is the same flow as Al Ummah Auth.
