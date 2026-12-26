// Validate the pre-redesign article redirects against the built site (dist/).
//
// Before the redesign, posts were published at /<slug>. Those URLs are a fixed
// historical set, so they are listed here rather than derived from the current
// posts: renaming or removing a post must fail this check, not silently drop
// the promise. dist/_redirects is what both Netlify and the Cloudflare Worker
// serve from.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SITE = 'https://evanharmon.com';
const LEGACY_SLUGS = [
  'book-summary-phoenix-project',
  'how-to-setup-git-to-use-a-different-git-commit-identity-based-on-the-repos-directory',
  'kcte-ai-platforms',
  'kcte-claude-code-agentic-ai-design-patterns',
];

const DIST = resolve('dist');
const REDIRECTS = join(DIST, '_redirects');
const RSS = join(DIST, 'rss.xml');

for (const file of [DIST, REDIRECTS, RSS]) {
  if (!existsSync(file)) {
    console.error(`FAIL: ${file} not found — run the build first (task build)`);
    process.exit(1);
  }
}

// The first matching rule wins on both hosts, so keep the first per source.
const rules = new Map();
for (const line of readFileSync(REDIRECTS, 'utf-8').split('\n')) {
  const rule = line.trim();
  if (!rule || rule.startsWith('#')) continue;
  const [from, to, status] = rule.split(/\s+/);
  if (!rules.has(from)) rules.set(from, { to, status });
}

const rssLinks = new Set(
  [...readFileSync(RSS, 'utf-8').matchAll(/<link>([^<]+)<\/link>/g)].map((m) => m[1].replace(/\/$/, ''))
);

let errors = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  errors++;
};

for (const slug of LEGACY_SLUGS) {
  const target = `/blog/${slug}`;

  // Cloudflare matches the source path exactly, so both forms need a rule.
  for (const from of [`/${slug}`, `/${slug}/`]) {
    const rule = rules.get(from);
    if (!rule) fail(`[${from}] has no redirect rule`);
    else if (rule.to !== target || rule.status !== '301') {
      fail(`[${from}] must be a 301 to ${target}, got ${rule.status} to ${rule.to}`);
    }
  }

  // Netlify serves an existing file in preference to an unforced redirect.
  if (existsSync(join(DIST, slug)) || existsSync(join(DIST, `${slug}.html`))) {
    fail(`[/${slug}] is also a built page, which would shadow its redirect`);
  }

  const page = join(DIST, 'blog', slug, 'index.html');
  if (!existsSync(page)) {
    fail(`[${target}] is a redirect target but was not built`);
    continue;
  }
  const canonical = readFileSync(page, 'utf-8').match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i)?.[1];
  if (canonical?.replace(/\/$/, '') !== `${SITE}${target}`) {
    fail(`[${target}] canonical must stay on ${SITE}${target}, got ${canonical}`);
  }
  if (!rssLinks.has(`${SITE}${target}`)) fail(`[${target}] is missing from the RSS feed`);
  if (rssLinks.has(`${SITE}/${slug}`)) fail(`[/${slug}] is still linked from the RSS feed`);
}

if (errors > 0) {
  console.error(`\n${errors} redirect error(s) across ${LEGACY_SLUGS.length} pre-redesign article URL(s)`);
  process.exit(1);
}
console.log(`Redirects OK: ${LEGACY_SLUGS.length} pre-redesign article URL(s) redirect to their /blog/ page`);
