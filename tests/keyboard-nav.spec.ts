// keyboard-nav.spec.ts — the site header must be operable by keyboard alone at
// every width, so these tests press real keys instead of calling focus().
import { expect, test, type Page } from '@playwright/test';
import { NAV } from '../src/data/site';

// WebKit on macOS leaves links out of the Tab order unless Option is held.
const tabKey = (browserName: string) => (browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');

// Header.astro collapses the nav at 860px. The other widths are a tablet, a
// phone and the narrowest supported viewport.
const COMPACT_WIDTHS = [860, 768, 390, 320];

const header = (page: Page) => page.locator('.site-head');
// By href: on desktop the ❖ separator is part of each link's accessible name.
const navLink = (page: Page, href: string) => header(page).locator(`.nav a[href="${href}"]`);

for (const width of COMPACT_WIDTHS) {
  test(`compact menu works by keyboard at ${width}px`, async ({ page, browserName }) => {
    const tab = tabKey(browserName);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');

    const toggle = header(page).locator('.nav-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    for (const { href } of NAV) {
      await page.keyboard.press(tab);
      await expect(navLink(page, href)).toBeFocused();
    }

    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(navLink(page, NAV[0].href)).toBeHidden();
    await expect(toggle).toBeFocused();
  });
}

test('desktop header keeps its focus order', async ({ page, browserName }) => {
  const tab = tabKey(browserName);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');

  const order = [
    header(page).locator('.brand'),
    ...NAV.map(({ href }) => navLink(page, href)),
    header(page).locator('#theme-toggle'),
    header(page).getByRole('link', { name: 'RSS feed' }),
  ];
  await order[0].focus();
  for (const next of order.slice(1)) {
    await page.keyboard.press(tab);
    await expect(next).toBeFocused();
  }

  // The compact toggle is hidden here, so the next stop is outside the header.
  await page.keyboard.press(tab);
  await expect(header(page).locator(':focus')).toHaveCount(0);
});
