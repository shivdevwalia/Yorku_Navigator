import { expect, test as base } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Calm launch params: low quality, no intro, no tutorial. Tests add their own on top. */
export const CALM = 'quality=low&intro=0&tutorial=0';

export interface Problems {
  errors: string[];
  csp: string[];
}

/**
 * `test` with a `problems` fixture: collects console errors, uncaught exceptions and CSP violations.
 * Specs that care assert it is empty; the rest ignore it.
 */
export const test = base.extend<{ problems: Problems }>({
  problems: async ({ page }, use) => {
    const problems: Problems = { errors: [], csp: [] };
    page.on('pageerror', (e) => problems.errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      const text = m.text();
      if (/Content Security Policy/i.test(text)) problems.csp.push(text);
      else if (m.type() === 'error') problems.errors.push(`console.error: ${text}`);
    });
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => {
        console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`);
      });
    });
    await use(problems);
  },
});

export { expect };

export const searchBox = (page: Page) =>
  page.getByRole('combobox', { name: 'Where do you want to go?' });

/** Wait until the campus data is loaded (search enabled) and the loading screen is gone. */
export async function waitReady(page: Page): Promise<void> {
  await expect(searchBox(page)).toBeEnabled({ timeout: 90_000 });
  await expect(page.locator('.loading.done')).toBeAttached({ timeout: 90_000 });
}

export async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`/?${CALM}${query ? `&${query}` : ''}`);
  await waitReady(page);
}

/** Dialog by accessible name. */
export const dialog = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });

export async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `docs/screenshots/e2e-${name}.png` });
}
