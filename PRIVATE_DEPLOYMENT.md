# Personal production deployment

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/MeiTetsuH/EdgeKintai)

This fork preserves the customized personal EdgeKintai deployment (`worktime` / `https://attendance.mingzhe.uk`) and merges verified releases from `workHMZ/EdgeKintai`. The GitHub repository itself is public; do not commit secrets, database dumps, or local credentials.

## Overrides to retain during synchronization

- `wrangler.jsonc`: Worker/account identity (`worktime`), disabled `workers.dev`/preview URLs, `HEALTH_PROBE_ALLOWED_ORIGINS`, and the `00000000-0000-0000-0000-000000000000` D1 placeholder while the live Cloudflare instance is retired so one-click redeployment (`Deploy to Cloudflare` or `npm run deploy:cf`) can provision a fresh `edge-kintai-db-v2` automatically.
- `README.md`: the top `Deploy to Cloudflare` button points to `https://github.com/MeiTetsuH/EdgeKintai` so one-click deployment installs this customized fork rather than the upstream template.
- `vitest.config.mts`: the marked deployment-only block reads the actual probe allowlist from `wrangler.jsonc` and appends it to the isolated test bindings without loading `.dev.vars`.
- `test/private-health-cors.test.ts`: verifies the real deployment origins independently of upstream health tests.
- `artifacts/intro-film/`: archived source scripts, anonymous DOM snapshots, and master assets for the Japanese README intro video (ignored by Wrangler asset bundling).
- This document.

## One-click redeployment and D1 backup restore

The live Cloudflare Worker and D1 instance were retired on 2026-12-28 after exporting a full SQL snapshot to gitignored local `backups/` (and the personal archive). Because official holidays and expired sessions now refresh lazily in the background (`"triggers": { "crons": [] }`), redeploying this fork does not consume any of the five Workers Free cron triggers.

To redeploy later with all personal customizations intact:

1. Click the **Deploy to Cloudflare** button above (or run `npm run deploy:cf` locally) to provision a new `edge-kintai-db-v2` D1 database, configure `SETUP_TOKEN`, and deploy `worktime`.
2. Reattach `attendance.mingzhe.uk` (or temporarily set `"workers_dev": true` if deploying without the custom domain).
3. Optional — restore historical data from the gitignored local SQL dump:
   ```sh
   npx wrangler d1 execute edge-kintai-db-v2 --remote --file=backups/edge-kintai-db-v2_2026-12-28.sql
   ```

## Browser health probe

The existing public `GET /health` endpoint is lightweight liveness and does not query D1. Like the R2FileBox deployment, only these exact browser Origin values can read it:

- `https://mingzhe.uk`
- `https://workhmz.github.io`

An Origin has no pathname or trailing slash. The GitHub Pages project path is not part of the allowlist. There is no GitHub Actions health-monitor workflow.

Example for either allowed website:

```js
const response = await fetch('https://attendance.mingzhe.uk/health', {
  mode: 'cors',
  credentials: 'omit',
  cache: 'no-store',
  signal: AbortSignal.timeout(5000),
});
const result = await response.json();
if (!response.ok || result.ok !== true || result.service !== 'edge-kintai') {
  throw new Error('Attendance liveness probe failed');
}
```

This probe does not prove database readiness. `/api/health/ready` requires an authenticated session and does not grant public CORS access. CORS restricts browser response access; it does not prevent non-browser requests to the public liveness endpoint.

## Release checks

Before deploying, run `npm ci`, `npm run verify`, and `npm run deploy:dry-run`. `npm run deploy` applies outstanding D1 migrations before uploading the Worker. Obtain deployment authorization before running it.

After merging an upstream release, compare the documented private delta and preserve upstream test contracts:

```sh
git diff <upstream-commit-or-tag> --name-only
git diff --exit-code <upstream-commit-or-tag> -- test/health.test.ts
rg -n 'PRIVATE DEPLOYMENT OVERRIDE' vitest.config.mts
npm run verify
```

Do not use `merge=ours` or `assume-unchanged`, which can hide upstream fixes. Verify CI status, the Cloudflare deployment version and the live endpoint independently.

## Dependency and runtime maintenance recorded on 2026-12-03

The four deployment override paths above remain intentional fork customizations. Shared dependency manifests and lockfiles match `workHMZ/EdgeKintai` commit `66e645c` (December dependency and security updates on top of `2.9.1`) byte-for-byte:

- `wrangler` `^4.171.0` and `@cloudflare/vitest-plugin` `^1.10.3` share `miniflare` `5.20261201.0-beta`, which pins `ws` `8.23.1` and patches [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) natively (`undici` `7.30.2`, `zod` `4.6.6`), so no scoped overrides are needed. `hono` is `^4.13.23`, `vitest` `^5.1.2` and `@cloudflare/workers-types` `^5.20261202.1`.
- `eslint` `^10.16.0` resolves `cross-spawn` `7.1.2`, which patches [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), and `minimatch` `11.0.10` within its `^11.0.5` range; the `minimatch` override removed on 2026-11-17 stays removed (`npm audit`: 0 vulnerabilities).
- `wrangler.jsonc` keeps `compatibility_date` (`2026-11-10`), `upload_source_maps` and `observability` (`redact_query_string`, `logs`, `traces`) aligned with upstream while retaining the personal Worker/account/D1/Origin settings. This update does not change `compatibility_date`.
- `.nvmrc` pins Node `24.22.1`; `package.json` keeps `engines.node` at `>=24.22.1 <25`. Node `24.23.0` is the latest 24.x; the floor stays at `24.22.1`, matching the `NODE_VERSION=24.22.1` build variable documented in `README.md`.
- The CI workflow pins `actions/setup-node` to `v7.2.0` and `actions/checkout` to `v7.0.1` by commit SHA.

On the next upstream merge, review `package.json` and `package-lock.json` alongside the four override paths, keep both repositories' manifests and lockfiles aligned using npm, inspect `npm audit`, and run `npm run verify` plus `npm run deploy:dry-run`.

The existing Cloudflare Git integration follows this fork's `main` and runs the project's verification/deployment scripts. Wait for that deployment rather than issuing a duplicate manual deploy. Check the active version and public `/health` independently; unauthenticated `/api/health/ready` must remain protected.
