// Validate that post dates render identically regardless of build timezone.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const ASTRO_BIN = resolve('node_modules/.bin/astro');
const TIME_ZONES = ['UTC', 'America/Chicago'];

const ARTICLE_DATE = new Intl.DateTimeFormat('en', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const LEDGER_DATE = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function buildSite(timeZone, outDir) {
  const result = spawnSync(ASTRO_BIN, ['build', '--outDir', outDir], {
    env: { ...process.env, TZ: timeZone },
    encoding: 'utf-8',
  });
  if (result.error || result.status !== 0) {
    console.error(`FAIL [TZ=${timeZone}] astro build failed`);
    if (result.error) console.error(result.error.message);
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    return false;
  }
  return true;
}

function collectFiles(root, dir = root) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectFiles(root, full));
    else files.push(relative(root, full));
  }
  return files;
}

function parseRssItems(xml) {
  const items = [];
  for (const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = match[1];
    const link = block.match(/<link>([^<]+)<\/link>/)?.[1]?.trim();
    const pubDate = block.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1]?.trim();
    items.push({ link, pubDate });
  }
  return items;
}

let errors = 0;
const fail = (message) => {
  console.error(`FAIL ${message}`);
  errors++;
};

const tmpRoot = mkdtempSync(join(tmpdir(), 'validate-dates-'));

try {
  const utcDir = join(tmpRoot, 'utc');
  const chicagoDir = join(tmpRoot, 'chicago');

  if (!buildSite(TIME_ZONES[0], utcDir) || !buildSite(TIME_ZONES[1], chicagoDir)) {
    process.exitCode = 1;
  } else {
    // Only compare date-bearing surfaces; other pages (e.g. brand/index.html via Crest.astro)
    // embed a random id on every build and will always differ.
    const paths = new Set([
      'index.html',
      'rss.xml',
      ...collectFiles(utcDir, join(utcDir, 'blog')),
      ...collectFiles(chicagoDir, join(chicagoDir, 'blog')),
    ]);
    const sortedPaths = [...paths].sort();

    for (const rel of sortedPaths) {
      const utcPath = join(utcDir, rel);
      const chicagoPath = join(chicagoDir, rel);
      const inUtc = existsSync(utcPath);
      const inChicago = existsSync(chicagoPath);

      if (!inUtc && !inChicago) fail(`[${rel}] missing from both builds`);
      else if (!inUtc) fail(`[${rel}] exists only in ${TIME_ZONES[1]} build`);
      else if (!inChicago) fail(`[${rel}] exists only in ${TIME_ZONES[0]} build`);
      else if (!readFileSync(utcPath).equals(readFileSync(chicagoPath))) {
        fail(`[${rel}] differs between ${TIME_ZONES[0]} and ${TIME_ZONES[1]} builds`);
      }
    }

    // Guard against empty output or two equally shifted builds by checking UTC pubDates directly.
    const rssPath = join(utcDir, 'rss.xml');
    const blogIndexPath = join(utcDir, 'blog', 'index.html');
    const items = existsSync(rssPath) ? parseRssItems(readFileSync(rssPath, 'utf-8')) : [];
    const blogIndexHtml = existsSync(blogIndexPath) ? readFileSync(blogIndexPath, 'utf-8') : '';

    let datedPosts = 0;

    for (const item of items) {
      if (!item.link) {
        fail('[rss.xml] item missing <link>');
        continue;
      }
      // publishDate is optional in src/content.config.ts; undated posts omit <pubDate>.
      if (!item.pubDate) continue;

      datedPosts++;
      const date = new Date(item.pubDate);
      if (Number.isNaN(date.getTime())) {
        fail(`[${item.link}] invalid <pubDate> "${item.pubDate}"`);
        continue;
      }

      const pathname = new URL(item.link).pathname.replace(/^\/|\/$/g, '');
      const articleRel = join(pathname, 'index.html');
      const articlePath = join(utcDir, articleRel);
      const expectedArticle = ARTICLE_DATE.format(date);
      const expectedLedger = LEDGER_DATE.format(date);

      if (!existsSync(articlePath)) {
        fail(`[${articleRel}] article page not found`);
      } else if (!readFileSync(articlePath, 'utf-8').includes(expectedArticle)) {
        fail(`[${articleRel}] missing expected UTC date "${expectedArticle}"`);
      }

      if (!blogIndexHtml.includes(expectedLedger)) {
        fail(`[blog/index.html] missing expected UTC ledger date "${expectedLedger}" for ${item.link}`);
      }
    }

    if (datedPosts === 0) {
      fail('[rss.xml] contains no dated <item> entries');
    }

    if (errors > 0) {
      console.error(`\n${errors} date validation error(s)`);
      process.exitCode = 1;
    } else {
      console.log(
        `Dates OK: ${datedPosts} dated post(s) and ${sortedPaths.length} file(s) identical across ${TIME_ZONES[0]} and ${TIME_ZONES[1]} builds`
      );
    }
  }
} finally {
  rmSync(tmpRoot, { recursive: true, force: true });
}
