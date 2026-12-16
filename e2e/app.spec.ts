import { CALM, expect, test, waitReady } from './fixtures';

test('app loads with no console errors, exceptions or CSP violations', async ({ page, problems }) => {
  await page.goto(`/?${CALM}`);
  await waitReady(page);
  await expect(page.locator('canvas').first()).toBeVisible();
  // give lazy chunks / first frames a moment to throw if they are going to
  await page.waitForTimeout(3000);
  expect(problems.csp).toEqual([]);
  expect(problems.errors).toEqual([]);
});

test('the CSP header is the one from vercel.json', async ({ page }) => {
  const res = await page.goto(`/?${CALM}`);
  expect(res?.headers()['content-security-policy']).toContain("default-src 'self'");
});
