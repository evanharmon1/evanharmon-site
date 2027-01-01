import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Automated accessibility checks — the WCAG 2.x A/AA rules axe can detect.
// axe finds only ~a third to half of WCAG issues: this is the automated FLOOR,
// not a substitute for keyboard / screen-reader testing. Tag a11y tests
// `@a11y` so `task test:a11y` selects them. Requires @playwright/test and
// @axe-core/playwright as devDependencies (add them if missing) plus an
// install run with your package manager — until then `tsc` / `astro check`
// can't type-check this file.

// Chromium only: axe analyzes the DOM, so results don't vary by engine, and
// CI installs just chromium — any firefox/webkit projects in the playwright
// config would fail to launch there. Skipped before fixtures, so no browser
// binary is needed for the skipped projects.
test.skip(({ browserName }) => browserName !== 'chromium', 'a11y (axe) runs on chromium only');

// Emulate prefers-reduced-motion: entrance animations otherwise race axe —
// mid-animation opacity blends foreground colors into false color-contrast
// violations on styles that are AA-clean when settled. Reduced motion renders
// final styles immediately (and exercises the site's own reduced-motion
// support). Since Playwright 1.61, reducedMotion lives under use.contextOptions.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

test('homepage has no detectable accessibility violations @a11y', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page })
    // Tags are not cumulative — the 2.2 tags must be listed alongside 2.0/2.1
    // to actually assert the WCAG 2.2 AA floor the docs commit to.
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});

test('every Work engraving loads and has an accessible name @a11y', async ({ page }) => {
  await page.goto('/');
  const work = page.locator('#projects');
  const expected = [
    ['Ponderous Development', 'A vise mounted on a workbench'],
    ['Lawnomator', 'A hand-pushed reel mower'],
    ['Sommer Lawn & Landscape', 'A clipped tree and garden spade'],
    ['KC Tech Enthusiasts', 'The Kansas City skyline'],
    ['GitHub', 'A branching Git commit graph'],
    ['Memex', 'An open card catalogue drawer'],
  ];
  await expect(work.getByRole('img')).toHaveCount(expected.length);
  for (const [title, name] of expected) {
    const engraving = work.getByRole('link', { name: new RegExp(`^${title}`) }).getByRole('img', { name, exact: true });
    await engraving.scrollIntoViewIfNeeded();
    await engraving.evaluate((image: HTMLImageElement) => image.decode());
    await expect(engraving).toBeVisible();
  }
});

// Untagged on purpose: `task test:e2e` skips @a11y specs, and only that task gates.
// The bio's first letter is a separate element so it can be styled as a drop cap;
// assistive technology must still read the whole first word.
for (const path of ['/', '/about']) {
  test(`the bio on ${path} is read with its first letter`, async ({ page }) => {
    await page.goto(path);
    expect(await page.locator('.bio').ariaSnapshot()).toMatch(/^- paragraph: I’m a technologist/);
  });
}

// The reason axe-in-Playwright beats Lighthouse: test INTERACTIVE states too.
// Uncomment and adapt once the app has real UI:
// test('nav menu (open) has no violations @a11y', async ({ page }) => {
//   await page.goto('/')
//   await page.getByRole('button', { name: /menu/i }).click()
//   const results = await new AxeBuilder({ page }).analyze()
//   expect(results.violations).toEqual([])
// })

// Untagged on purpose: `task test:e2e` skips @a11y specs, and the a11y CI job
// does not gate. axe cannot be relied on here either — it reports text over a
// background image as "incomplete", not as a violation — so this measures the
// colours a post actually paints.
for (const palette of ['parchment', 'midnight']) {
  test(`small article links meet 4.5:1 contrast in ${palette}`, async ({ page }) => {
    await page.addInitScript((p) => localStorage.setItem('almanac-theme', p), palette);
    await page.goto('/blog/book-summary-phoenix-project');
    await expect(page.locator('html')).toHaveAttribute('data-palette', palette);

    for (const selector of ['.post .back', '.post .tag']) {
      const link = page.locator(selector).first();
      await expect(link).toBeVisible();
      const ratio = await link.evaluate((el) => {
        const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        const rgba = (css: string) => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = css;
          ctx.fillRect(0, 0, 1, 1);
          return [...ctx.getImageData(0, 0, 1, 1).data];
        };
        const luminance = (rgb: number[]) => {
          const [r, g, b] = rgb.map((v) => {
            const c = v / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        // The nearest opaque background is the paper the link sits on.
        let node: Element | null = el;
        while (node && rgba(getComputedStyle(node).backgroundColor)[3] < 255) node = node.parentElement;
        if (!node) throw new Error('no opaque background behind the link');
        const [light, dark] = [getComputedStyle(el).color, getComputedStyle(node).backgroundColor]
          .map((css) => luminance(rgba(css).slice(0, 3)))
          .sort((a, b) => b - a);
        return (light + 0.05) / (dark + 0.05);
      });
      expect(ratio, `${selector} on ${palette}`).toBeGreaterThanOrEqual(4.5);
    }
  });
}
