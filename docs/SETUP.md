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

1. Deploy the matching brand build first so Auth enforces confidential clients
   and PKCE. The old shared IDs stay protected during the transition. Never
   reuse their secrets or redirect local development to a regional client.
2. For an existing database, run `node scripts/check.mjs` and generate a migration
   with `node scripts/register-maktab.mjs qa` (then `stage` and `production` for
   their respective databases). Check the database ID against
   `config/environments.json` and confirm that no Maktab web registration already
   exists before applying the SQL. Save the generated SQL as UTF-8 and pass
   the file to Wrangler with `--file`. Windows PowerShell can strip JSON
   quotes if the SQL is passed inline. The single statement validates the
   JSON and inserts all three **disabled**. Read back the grants, scopes,
   redirect URIs and metadata as JSON and compare them with the environment's
   seeds. Confirm each row has `enabled = 0` and a null secret hash. Never
   rerun the full bootstrap on an existing database.
3. While the registration is disabled, rotate its secret in Auth Admin
   (`POST /admin/clients/:id/rotate`). Transfer the one-time value directly
   to that region's server secret store. The release CLI requires an enabled
   client and cannot perform this first provisioning step.
4. Account event delivery is **off**. The server does not yet implement the
   receiver. The pinned issuer also sends events to every eligible subscriber
   of a given event type. Before allowing delivery, require a verified
   relationship between the account and destination client when queueing and
   delivering each account change. Check that the regional account and event
   refer to the same identity across role or email changes. A client-specific
   verification event alone cannot prove this. Once the region verifies signed events at `/auth/oidc/events`
   and returns 202, add its exact URL to `ACCOUNT_EVENT_WEBHOOK_URLS` in the
   corresponding Auth Worker and update the CI allowlist check. Never point
   callbacks or events at a different region.
5. After checking the server has the matching secret and callbacks, enable
   only that client in a migration guarded by `WHERE tenant_id = 'default'
   AND id = '<regional client ID>' AND enabled = 0 AND length(client_secret_hash) > 0`.
   Set `enabled = 1` and `updated_at = unixepoch() * 1000`. Require one changed
   row. Verify callback, signed-in session and account event delivery in QA
   before stage and production. To roll back, disable the affected
   registration and remove its traffic.

## Email (Resend)

`hamzalabs.dev` already has its Resend records: DKIM at `resend._domainkey`, and MX and SPF on `send.hamzalabs.dev`.
They sit beside the Proton Mail records (apex MX, SPF and DKIM), which stay as they are. DNS changes here only add
records.

## Release flow (QA)

The pinned source uses OpenAuth 1.3.0, which does not return an ID token.
For the QA package only, apply `git -C upstream apply ../config/qa-openauth.patch`
before the frozen install in a clean checkout. This pins OpenAuth 1.7.1 using
the registry URL and integrity from AlUmmahNowAuth commit
`b32c7363e1828f73f819c998286ac9d5f4e226b1`. The patch changes dependency
versions only. Updating the entire issuer requires a separate schema review.
Remove the patch when the pinned source includes the compatible library.

CI exercises the branded Worker with local test storage and synthetic accounts.
It verifies a signed ID token for each regional QA callback, including nonce,
audience, authentication time, method, session ID and access token binding.
These tests do not enable live registrations or establish regional hosting.

The `issuer` CI job builds the QA Auth Worker from the pinned source and
checks the confidential and PKCE lists for the nine regional Maktab client IDs
and all three legacy IDs. It runs a second dry run from the extracted archive
so the empty assets directory is covered. Only a push to
`main` publishes the `hamza-labs-auth-qa-<commit>` build artifact. This does
not deploy the Worker or run migrations.

For a QA issuer update, select the artifact from the successful run on the
reviewed merge commit. Unzip the GitHub artifact in a clean directory. With
the QA account selected and Wrangler ~4.166.0, prepare the package and record
the current deployment and version ID for rollback.

```bash
mkdir issuer
tar -xzf hamza-labs-auth-qa.tar.gz -C issuer
cd issuer
test -d public
wrangler deployments list --name hamza-labs-auth-qa
curl -fsS 'https://auth.qa.hamzalabs.dev/health?deep=1'
```

Compare the name, bindings, variables and routes to `config/wrangler/auth.qa.json`.
Confirm the QA secrets are provisioned and the current health checks pass.
Deploy with `wrangler deploy --config wrangler.json`. Repeat the health request.
Require `status` to be `ok`, environment `qa`, issuer `https://auth.qa.hamzalabs.dev`
and version equal to the newly deployed version ID. Check discovery and a QA
sign-in before proceeding.

**Rollback order matters.** Before reverting to an issuer without the regional
client policies, stop regional traffic and disable every affected QA client
in `oauth_clients` for tenant `default` using the IDs in `config/clients.qa.json`.
Verify that every registered regional client has `enabled = 0`. Older versions
cannot enforce the new client authentication and PKCE requirements. Only then
run `wrangler rollback <previous-version-id> --name hamza-labs-auth-qa`.
Recheck deployments, deep health, discovery and QA sign-in. For versions
predating the metadata binding, verify the version through the deployments list.

This package is only for QA. The steps below cover initial setup.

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
