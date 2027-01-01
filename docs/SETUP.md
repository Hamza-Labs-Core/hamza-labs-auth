# Setup

Nothing here is created until the step before it is done. Names only: secret values never go in this repo,
an issue or a PR.

## Cloudflare

Hamza Labs Auth runs in the shared Cloudflare account, which also holds Al Ummah Auth and the
`hamzalabs.dev` zone, so each host is a plain Workers custom domain and needs no Cloudflare for SaaS.

| Kind | QA | Stage | Production |
|---|---|---|---|
| Workers | `hamza-labs-auth-qa`, `hamza-labs-auth-admin-qa`, `hamza-labs-profile-qa`, `hamza-labs-audit-consumer-qa` | `-stage` | no suffix |
| Hosts | `auth.qa.hamzalabs.dev`, `account.qa.hamzalabs.dev`, `admin.auth.qa.hamzalabs.dev` | `*.stage.hamzalabs.dev` | `auth.hamzalabs.dev`, `account.hamzalabs.dev`, `admin.auth.hamzalabs.dev` |
| D1 | `hamza-labs-auth-d1-qa`, `hamza-labs-audit-d1-qa` | `-stage` | `hamza-labs-auth-d1`, `hamza-labs-audit-d1` |
| KV | `APP_CONFIG`, `AUTH_STORAGE`, `TOKEN_REVOCATIONS`, `AUTH_THEMES` (one set each) | the same | the same |
| Queues | `hamza-labs-audit-events-qa`, `hamza-labs-moderation-actions-qa`, `hamza-labs-account-events-qa`, plus dead-letter queues | `-stage` | no suffix |
| Secrets | Worker secrets (the shared Secrets Store is near its 100-entry limit) | the same | the same |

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

### Regional Maktab sign-in

Each environment has one confidential client per region. The KSA, EU and US
clients accept only their own HTTPS callbacks. The anonymous editor has no
callback. Desktop and mobile keep their existing registrations.

For an existing database, run `node scripts/check.mjs` and generate a migration
with `node scripts/register-maktab.mjs qa` (then `stage` and `production` for
their respective databases). Check the database ID against
`config/environments.json` and confirm that no Maktab web registration already
exists before applying the SQL. It inserts all three **disabled** in one
statement. Never rerun the full bootstrap on an existing database.

Deploy the matching brand build so Auth enforces confidential clients and PKCE.
Provision each secret independently with the Auth release tooling and the
regional server's secret store. Verify the matching callback, signed-in session
and account event handler in QA before rollout. Keep unavailable regions
disabled. To roll back, disable the affected registration and remove its
traffic. Never point its callbacks or events at a different region.

## Email (Resend)

`hamzalabs.dev` already has its Resend records: DKIM at `resend._domainkey`, and MX and SPF on `send.hamzalabs.dev`.
They sit beside the Proton Mail records (apex MX, SPF and DKIM), which stay as they are. DNS changes here only add
records.

## Release flow (QA)

1. Pin a commit or release tag of `Al-Ummah-Now/AlUmmahNowAuth` in `config/environments.json`.
2. In that checkout, swap in the Hamza Labs brand and theme:
   ```bash
   node --experimental-strip-types scripts/brand/apply.ts \
     --brand <hamza-labs-auth>/brand/brand.json \
     --themes <hamza-labs-auth>/brand/theme
   ```
3. Bootstrap QA D1 once from the pure DDL snapshot (zero Al Ummah Now clients/roles) with `scripts/brand/d1-bootstrap.ts` + `config/clients.qa.json`.
4. Deploy the four QA Workers using `config/wrangler/{auth,profile,admin,audit-consumer}.qa.json` and put the QA Worker secrets (`wrangler secret put`).
5. Production is created and deployed separately after QA passes.
