# Setup

Nothing here is created until the step before it is done. Names only: secret values never go in this repo,
an issue or a PR.

## Cloudflare

Hamza Labs Auth runs in the shared Cloudflare account, which also holds Al Ummah Auth and the
`hamzalabs.dev` zone, so each host is a plain Workers custom domain and needs no Cloudflare for SaaS.

| Kind | QA | Production |
|---|---|---|
| Workers | `hamza-labs-auth-qa`, `hamza-labs-auth-admin-qa`, `hamza-labs-profile-qa`, `hamza-labs-audit-consumer-qa` | the same names without `-qa` |
| Hosts | `auth.qa.hamzalabs.dev`, `account.qa.hamzalabs.dev`, `admin.auth.qa.hamzalabs.dev` | `auth.hamzalabs.dev`, `account.hamzalabs.dev`, `admin.auth.hamzalabs.dev` |
| D1 | `hamza-labs-auth-d1-qa`, `hamza-labs-audit-d1-qa` | `hamza-labs-auth-d1`, `hamza-labs-audit-d1` |
| KV | `APP_CONFIG`, `AUTH_STORAGE`, `TOKEN_REVOCATIONS`, `AUTH_THEMES` (one set each) | the same |
| Queues | `hamza-labs-audit-events-qa`, `hamza-labs-moderation-actions-qa`, `hamza-labs-account-events-qa`, plus dead-letter queues | the same names without `-qa` |
| Secrets | Worker secrets (the shared Secrets Store is near its 100-entry limit) | the same |

## Secret names

Worker: `RESEND_API_KEY`, `KEY_ENCRYPTION_MASTER_KEY`, `SESSION_SECRET`, `PROFILE_DATA_KEY`, `CLIENT_SECRET_SALT`,
`INTERNAL_API_KEY`, `TURNSTILE_SECRET`, `BOT_BYPASS_SECRET`, `AUDIT_WEBHOOK_SECRET`, `ADMIN_CLIENT_SECRET`,
`E2E_CODE_SINK_SECRET` (QA only), `TEST_PROMOTE_SECRET` (QA only).

Linking: `AUN_LINK_CLIENT_SECRET` holds Hamza Labs Auth's client secret at Al Ummah Auth. Al Ummah Auth keeps
`HL_LINK_CLIENT_SECRET` for the reverse direction.

CI: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. A package-read token is needed only if GitHub can't grant this
repository Actions access to the `@al-ummah-now` packages across organizations.

QA's D1, KV and queues exist; their ids are in `config/environments.json`. The Workers, hosts and Worker secrets
come with the first QA deploy. Production is created separately, after QA works.

D1 is changed only through migrations.

## Email (Resend)

`hamzalabs.dev` already has its Resend records: DKIM at `resend._domainkey`, and MX and SPF on `send.hamzalabs.dev`.
They sit beside the Proton Mail records (apex MX, SPF and DKIM), which stay as they are. DNS changes here only add
records.

## Release flow (planned)

1. Al Ummah Auth publishes a version.
2. A PR here bumps the pinned version. CI checks the brand and builds the Workers with this brand.
3. Merging deploys QA, then production after the release checks pass. This is the same flow as Al Ummah Auth.
