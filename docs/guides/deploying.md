# Deploying

The Cloudflare Worker `evanharmon-site` serves `https://evanharmon.com`,
including `/memex` and `/now`. Cloudflare handles DNS, Always Use HTTPS, and
the `301` redirect from `www.evanharmon.com` to `https://evanharmon.com`
(preserving path and query). The `/now` route is an ordinary page of the site.
These hosting facts were verified on 2027-01-01 after the cutover from Netlify
([issue #34](https://github.com/evanharmon1/evanharmon-site/issues/34)).

Custom domains, DNS records, and zone redirect rules are managed in Terraform
in `harmonops/harmon-infra` (`terraform/cloudflare.tf`). `wrangler.jsonc`
deliberately declares no routes and sets `workers_dev: false`, so Worker
deploys leave custom domains untouched.

## Environments

| Host | Production | PR previews |
| --- | --- | --- |
| Cloudflare Worker (`evanharmon-site`) | Live site at `https://evanharmon.com` (GitHub Environment `production`) | Per-PR Worker preview URLs (GitHub Environment `preview`) |
| Netlify (temporary fallback) | Retained unlinked for ~2 weeks post-cutover as an emergency fallback; retire and remove [`netlify.toml`](../../netlify.toml) afterward | Auto-deploys until retired |

## How to deploy

Production deploys are **release-first** — normal merges to `main` do **not**
go live automatically.

Merging the release-please PR makes [`release.yml`](../../.github/workflows/release.yml)
cut the tag/release, build the tagged commit, and run `wrangler deploy` against
the live `evanharmon-site` Worker.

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

### Live site (Cloudflare Worker)

1. Revert the bad change on `main` through a PR.
2. Either merge the resulting release-please PR, or go to **Actions** →
   **Release Please** → **Run workflow** and select `main` for an immediate
   deploy.

A manual dispatch from `main` deploys everything currently on `main`, including
unreleased commits. Dispatch from `main` rather than a release tag because the
`production` GitHub Environment accepts only protected branches.

### Emergency fallback to Netlify (while still retained)

If the Worker itself is unusable during the ~2-week fallback window:

1. In the Cloudflare dashboard for `evanharmon.com`, remove `evanharmon.com`
   from the `evanharmon-site` Worker's custom domains.
2. Add back DNS-only `A evanharmon.com -> 75.2.60.5` and
   `CNAME www.evanharmon.com -> evanharmon.netlify.app`.
3. Revert the switchover in `harmonops/harmon-infra` (`terraform/cloudflare.tf`)
   before the next Terraform apply so state matches.

Once the Netlify site is retired, remove this fallback section and
[`netlify.toml`](../../netlify.toml).

See the [runbooks](../runbooks/index.md) for operational procedures.

## Redirects and Memex

The Worker reads [`public/_redirects`](../../public/_redirects) and
[`public/_headers`](../../public/_headers) from `dist/`. The redirects file
holds permanent `301` redirects for older articles. Run `task validate:redirects`
to check them against the build.

The Worker's `_redirects` file cannot proxy to another domain, so
[`src/worker/index.ts`](../../src/worker/index.ts) proxies `/memex` and
`/memex/*` to Obsidian Publish (percent-encoding the nested URL so note names
with `+` characters work). These requests count toward the Workers request
limit; all other pages are served as static assets. Run `task validate:worker`
to check the routing and proxy behavior offline.

## Configuration and secrets

Edit [`wrangler.jsonc`](../../wrangler.jsonc) for the Worker's build and asset
routing settings. Edit `harmonops/harmon-infra` (`terraform/cloudflare.tf`) for
custom domains, DNS records, Always Use HTTPS, DNSSEC, and subdomain redirects
(`www.`, `blog.`, `memex.`, `projects.`).

The Worker workflows use the `CLOUDFLARE_ACCOUNT_ID` Actions variable and the
`CLOUDFLARE_API_TOKEN` repository secret. Use an Account API Token scoped
only to **Account → Workers Scripts → Edit**, with a one-year TTL and a
renewal reminder. To rotate it, use the token's **Roll** button and update
the repository secret with `gh secret set CLOUDFLARE_API_TOKEN`.

[`netlify.toml`](../../netlify.toml) remains in the repository temporarily
while Netlify is kept as a fallback.

See the [security guide](../architecture/security.md) for credential details.

## Post-cutover follow-ups

[Issue #34](https://github.com/evanharmon1/evanharmon-site/issues/34) tracks
the remaining post-cutover tidy-up:

- Add Cloudflare's DS record at Namecheap once 48 hours have passed since the
  nameserver cutover.
- Retire the Netlify site and remove [`netlify.toml`](../../netlify.toml) after
  ~2 weeks of clean production traffic on the Worker.
