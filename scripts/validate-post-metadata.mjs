// Validate that post metadata overrides render in <head> and unknown fields fail content sync.
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const COPY_ENTRIES = ['src', 'public', 'astro.config.ts', 'package.json', 'tsconfig.json'];
const SKIP_NODE_MODULES = new Set(['.astro', '.vite']);
const ANSI_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[a-zA-Z]`, 'g');

const VALID_POSTS = [
  {
    slug: 'metadata-override-canonical-robots',
    frontmatter: `---
title: Synthetic Canonical and Robots Override
metadata:
  canonical: https://example.com/custom-canonical
  robots:
    index: false
    follow: false
---`,
    expectedCanonical: 'https://example.com/custom-canonical',
    expectedRobots: 'noindex, nofollow',
  },
  {
    slug: 'metadata-override-noindex',
    frontmatter: `---
title: Synthetic Noindex Only
metadata:
  robots:
    index: false
---`,
    expectedCanonical: 'https://evanharmon.com/blog/metadata-override-noindex/',
    expectedRobots: 'noindex',
  },
  {
    slug: 'metadata-override-nofollow',
    frontmatter: `---
title: Synthetic Nofollow Only
metadata:
  robots:
    follow: false
---`,
    expectedCanonical: 'https://evanharmon.com/blog/metadata-override-nofollow/',
    expectedRobots: 'nofollow',
  },
  {
    slug: 'metadata-override-allow-all',
    frontmatter: `---
title: Synthetic Robots True
metadata:
  robots:
    index: true
    follow: true
---`,
    expectedCanonical: 'https://evanharmon.com/blog/metadata-override-allow-all/',
    expectedRobots: null,
  },
  {
    slug: 'metadata-override-default',
    frontmatter: `---
title: Synthetic Default Metadata
---`,
    expectedCanonical: 'https://evanharmon.com/blog/metadata-override-default/',
    expectedRobots: null,
  },
];

// File name deliberately avoids any substring from the expected validation messages.
const INVALID_FIXTURE_SLUG = 'bad-frontmatter-fixture';
const INVALID_FIXTURE_FRONTMATTER = `---
title: Synthetic Invalid Fixture
metadata:
  canonical: ftp://example.com/post
  description: should fail schema validation
  robots:
    indx: false
---`;

const EXPECTED_SYNC_ERRORS = [
  {
    label: 'non-http canonical URL',
    pattern: /canonical must be an absolute http or https URL/,
  },
  {
    label: 'unsupported metadata field',
    pattern: /Unrecognized key:\s*["']description["']/,
  },
  {
    label: 'misspelled robots key',
    pattern: /Unrecognized key:\s*["']indx["']/,
  },
];

function runAstro(tmpRoot, args) {
  const astroBin = join(tmpRoot, 'node_modules', '.bin', 'astro');
  return spawnSync(astroBin, args, {
    cwd: tmpRoot,
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    encoding: 'utf-8',
  });
}

function printAstroFailure(label, result) {
  console.error(`FAIL ${label}`);
  if (result.error) console.error(result.error.message);
  if (result.stdout) process.stderr.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
}

function getHead(html) {
  return html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '';
}

function getAttr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`, 'i'));
  return match ? (match[1] ?? match[2] ?? '') : null;
}

function getLinkHrefsByRel(head, rel) {
  const values = [];
  for (const [tag] of head.matchAll(/<link\b[^>]*>/gi)) {
    if (getAttr(tag, 'rel')?.toLowerCase() === rel) {
      const href = getAttr(tag, 'href');
      if (href !== null) values.push(href);
    }
  }
  return values;
}

function getMetaContents(head, attr, value) {
  const values = [];
  for (const [tag] of head.matchAll(/<meta\b[^>]*>/gi)) {
    if (getAttr(tag, attr)?.toLowerCase() === value) {
      const content = getAttr(tag, 'content');
      if (content !== null) values.push(content);
    }
  }
  return values;
}

let errors = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  errors++;
};

function assertRobots(label, head, expectedRobots) {
  const robots = getMetaContents(head, 'name', 'robots');
  if (expectedRobots === null) {
    if (robots.length !== 0) {
      fail(`[${label}] expected no robots meta tag, found ${JSON.stringify(robots)}`);
    }
  } else if (robots.length !== 1) {
    fail(`[${label}] expected 1 robots meta tag, found ${robots.length}`);
  } else if (robots[0] !== expectedRobots) {
    fail(`[${label}] robots was "${robots[0]}", expected "${expectedRobots}"`);
  }
}

// Resolve realpath so Astro/Vite see a canonical path on macOS where /var is a symlink.
const tmpRoot = realpathSync(mkdtempSync(join(tmpdir(), 'validate-post-metadata-')));

try {
  for (const entry of COPY_ENTRIES) {
    cpSync(resolve(entry), join(tmpRoot, entry), { recursive: true });
  }

  // Symlink each node_modules entry except .astro and .vite so synthetic posts
  // never pollute the real workspace's Astro or Vite caches.
  const realNodeModules = resolve('node_modules');
  const tmpNodeModules = join(tmpRoot, 'node_modules');
  mkdirSync(tmpNodeModules);
  for (const entry of readdirSync(realNodeModules)) {
    if (SKIP_NODE_MODULES.has(entry)) continue;
    symlinkSync(join(realNodeModules, entry), join(tmpNodeModules, entry));
  }

  const postsDir = join(tmpRoot, 'src', 'data', 'post');

  for (const post of VALID_POSTS) {
    writeFileSync(join(postsDir, `${post.slug}.md`), `${post.frontmatter}\n\nSynthetic body.\n`);
  }

  const buildResult = runAstro(tmpRoot, ['build']);
  if (buildResult.error || buildResult.status !== 0) {
    printAstroFailure('[astro build] failed for valid synthetic posts', buildResult);
    errors++;
  } else {
    for (const post of VALID_POSTS) {
      const htmlPath = join(tmpRoot, 'dist', 'blog', post.slug, 'index.html');
      if (!existsSync(htmlPath)) {
        fail(`[${post.slug}] rendered page not found at dist/blog/${post.slug}/index.html`);
        continue;
      }

      const head = getHead(readFileSync(htmlPath, 'utf-8'));

      const canonicals = getLinkHrefsByRel(head, 'canonical');
      if (canonicals.length !== 1) {
        fail(`[${post.slug}] expected 1 canonical link, found ${canonicals.length}`);
      } else if (canonicals[0] !== post.expectedCanonical) {
        fail(`[${post.slug}] canonical was "${canonicals[0]}", expected "${post.expectedCanonical}"`);
      }

      const ogUrls = getMetaContents(head, 'property', 'og:url');
      if (ogUrls.length !== 1) {
        fail(`[${post.slug}] expected 1 og:url meta tag, found ${ogUrls.length}`);
      } else if (ogUrls[0] !== post.expectedCanonical) {
        fail(`[${post.slug}] og:url was "${ogUrls[0]}", expected "${post.expectedCanonical}"`);
      }

      assertRobots(post.slug, head, post.expectedRobots);
    }

    const notFoundPath = join(tmpRoot, 'dist', '404.html');
    if (!existsSync(notFoundPath)) {
      fail('[404.html] rendered page not found at dist/404.html');
    } else {
      assertRobots('404.html', getHead(readFileSync(notFoundPath, 'utf-8')), 'noindex, nofollow');
    }

    // The build above proved the real posts validate; now verify schema rejection in one sync.
    const badPath = join(postsDir, `${INVALID_FIXTURE_SLUG}.md`);
    writeFileSync(badPath, `${INVALID_FIXTURE_FRONTMATTER}\n\nSynthetic body.\n`);
    try {
      const syncResult = runAstro(tmpRoot, ['sync']);
      const output = `${syncResult.stdout ?? ''}\n${syncResult.stderr ?? ''}`.replace(ANSI_RE, '');
      if (syncResult.error) {
        fail(`[astro sync] could not be executed: ${syncResult.error.message}`);
      } else if (syncResult.status === 0) {
        fail('[astro sync] expected schema validation to fail, but it exited 0');
      } else {
        for (const check of EXPECTED_SYNC_ERRORS) {
          if (!check.pattern.test(output)) {
            fail(`[${check.label}] astro sync output did not match ${check.pattern}`);
          }
        }
      }
    } finally {
      unlinkSync(badPath);
    }
  }

  if (errors > 0) {
    console.error(`\n${errors} post metadata validation error(s)`);
    process.exitCode = 1;
  } else {
    console.log(
      `Post metadata OK: ${VALID_POSTS.length} rendered post case(s) and 404.html verified, ${EXPECTED_SYNC_ERRORS.length} schema fault(s) rejected`
    );
  }
} finally {
  rmSync(tmpRoot, { recursive: true, force: true });
}
