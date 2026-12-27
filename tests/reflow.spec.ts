// reflow.spec.ts — articles and the site header must stay inside a 320px
// viewport without changing how ordinary prose wraps.
import { expect, test, type Page } from '@playwright/test';

const OVERFLOW_ARTICLES = [
  '/blog/kcte-claude-code-agentic-ai-design-patterns',
  '/blog/how-to-setup-git-to-use-a-different-git-commit-identity-based-on-the-repos-directory',
];

const UNCHANGED_WRAPPING_CASES = [
  { path: OVERFLOW_ARTICLES[0], width: 1280 },
  { path: '/blog/book-summary-phoenix-project', width: 320 },
];

const measureProseElements = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.prose *')].map((el) => {
      const { width, height } = el.getBoundingClientRect();
      return { width, height };
    })
  );

for (const path of OVERFLOW_ARTICLES) {
  test(`article fits inside 320px viewport: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);

    const { scrollWidth, checked, overflows } = await page.evaluate(() => {
      // Skip `code` inside `pre`, which scrolls inside its own box.
      const nodes = [...document.querySelectorAll('.prose a, .prose code')].filter(
        (el) => !(el.tagName === 'CODE' && el.closest('pre'))
      );
      const overflows: { text: string; left: number; right: number }[] = [];
      let checked = 0;

      for (const el of nodes) {
        for (const rect of el.getClientRects()) {
          checked += 1;
          if (rect.left < 0 || rect.right > 320) {
            overflows.push({
              text: (el.textContent ?? '').trim().slice(0, 60),
              left: rect.left,
              right: rect.right,
            });
          }
        }
      }

      return {
        scrollWidth: document.documentElement.scrollWidth,
        checked,
        overflows,
      };
    });

    expect(scrollWidth).toBeLessThanOrEqual(320);
    // Guard against vacuously passing if the selectors match nothing.
    expect(checked).toBeGreaterThan(0);
    expect(overflows).toEqual([]);

    // Check bar bounds directly so subpixel overflow fails even when scrollWidth rounds down.
    const header = await page.evaluate(() => {
      const bar = document.querySelector('.site-head .bar')?.getBoundingClientRect();
      const brand = document.querySelector('.site-head .brand')?.getBoundingClientRect();
      const toggle = document.querySelector('.site-head .nav-toggle')?.getBoundingClientRect();
      if (!bar || !brand || !toggle || bar.width === 0 || brand.width === 0 || toggle.width === 0) return null;
      return {
        bar: { left: bar.left, right: bar.right },
        brand: { left: brand.left, right: brand.right },
        toggle: { left: toggle.left, right: toggle.right },
      };
    });

    expect(header).not.toBeNull();
    if (!header) return;
    for (const item of [header.brand, header.toggle]) {
      expect(item.left).toBeGreaterThanOrEqual(header.bar.left - 0.5);
      expect(item.right).toBeLessThanOrEqual(header.bar.right + 0.5);
    }
  });
}

for (const { path, width } of UNCHANGED_WRAPPING_CASES) {
  test(`ordinary prose wrapping is unchanged at ${width}px: ${path}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);

    const before = await measureProseElements(page);
    expect(before.length).toBeGreaterThan(0);

    await page.addStyleTag({ content: '.prose { overflow-wrap: normal !important; }' });

    const after = await measureProseElements(page);
    expect(after).toEqual(before);
  });
}
