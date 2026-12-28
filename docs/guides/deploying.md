# Deploying

Netlify serves evanharmon.com today, including `/memex` and `/now`. The `www`
host redirects to the apex. The `/now` route is an ordinary page of the site.
These hosting facts were checked on 2026-12-27.

The Cloudflare Worker `evanharmon-site` is the prepared replacement. It is
deployed and serves no public site traffic. It has no custom domain and
`workers_dev` is false.

## Environments

| Host | Production | PR previews |
| --- | --- | --- |
| Netlify | Live site at evanharmon.com | One deploy preview per PR |
| Cloudflare Worker | GitHub Environment `production` | GitHub Environment `preview` |

## How to deploy

Netlify builds with `pnpm build` and publishes `dist/` after every merge to
`main`. A merge goes live without a release.

Merging the release-please PR makes [`release.yml`](../../.github/workflows/release.yml)
build the tagged commit and run `wrangler deploy`. A normal merge does not
deploy the Worker.

[`deploy-preview.yml`](../../.github/workflows/deploy-preview.yml) uploads a
Worker preview version for each eligible PR from this repository and posts the
preview URLs in a PR comment. It skips docs-only PRs, fork PRs, and runs
without `CLOUDFLARE_API_TOKEN`. Preview versions never receive production
traffic.

> **Bootstrap before the first Worker preview.** A preview upload requires an
> existing Worker. On a brand-new setup, run **Actions** → **Release Please**
> → **Run workflow** from `main` once to create it.

See the [CI/CD guide](../architecture/ci-cd.md) for workflow details.

## Rollback

### Live site (Netlify)

1. In the project's **Deploys** list, select **Lock to stop auto publishing**.
2. Open an earlier successful deploy and select **Publish deploy**.
3. Check that the site shows the restored version and that auto publishing is
   still locked.
4. Revert the bad change on `main` through a PR. Netlify still builds while
   publishing is locked. When the revert deploy succeeds, select
   **Publish deploy** on it, check the site, and then select
   **Unlock to start auto publishing**.

Netlify deletes old deploys after its retention period, so you can only restore
a deploy that still exists. These steps follow Netlify's documentation and have
not been tried here.

### Worker

Revert the bad change on `main` through a PR. Then go to
**Actions** → **Release Please** → **Run workflow** and select `main`.
A run from `main` deploys everything on that branch, including unreleased changes.
Use `main` for the dispatch because the `production` GitHub Environment
accepts only protected branches. GitHub should refuse a dispatch from a
release tag. Both Worker rollback routes are untested.

See the [runbooks](../runbooks/index.md) for operational procedures.

## Redirects and Memex

Both hosts read [`public/_redirects`](../../public/_redirects) and
[`public/_headers`](../../public/_headers) from `dist/`. The redirects file
holds permanent redirects for older articles. Run `task validate:redirects`
to check them against the build.

Netlify proxies `/memex/*` to Obsidian Publish using
[`netlify.toml`](../../netlify.toml). The Worker's `_redirects` file cannot
proxy to another domain. The Worker script proxies `/memex` and `/memex/*`
to Obsidian Publish. These requests count toward the Workers request limit.
Other pages are served as static assets. Run `task validate:worker` to check
the routing and proxy behavior offline.

## Configuration and secrets

Edit [`netlify.toml`](../../netlify.toml) for Netlify's build settings,
including `NODE_VERSION` and `PYTHON_VERSION`. Netlify needs no secret from
this repository.

Edit [`wrangler.jsonc`](../../wrangler.jsonc) for the Worker. The Worker
workflows use the `CLOUDFLARE_ACCOUNT_ID` Actions variable and the
`CLOUDFLARE_API_TOKEN` repository secret. Use an Account API Token scoped
only to **Account → Workers Scripts → Edit**, with a one-year TTL and a
renewal reminder. To rotate it, use the token's **Roll** button and update
the repository secret with `gh secret set CLOUDFLARE_API_TOKEN`.

See the [security guide](../architecture/security.md) for credential details.

## Cutover

[Issue #34](https://github.com/evanharmon1/evanharmon-site/issues/34) is open
and all cutover work is pending. The switch will move the public site to the
Worker's custom domains, which are managed outside `wrangler.jsonc`. The
Worker's release workflow will then deploy the live site. Check the Memex
route on a Worker preview before the switch.

Update this guide and the README at cutover. The live rollback procedure will change then.
