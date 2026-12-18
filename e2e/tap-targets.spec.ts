import { devices } from '@playwright/test';
import { CALM, expect, test, waitReady } from './fixtures';
import type { Locator, Page } from '@playwright/test';

/*
 * MOB-10: every tap target in the HUD and the main panels is at least 44×44 CSS px on touch screens
 * (phone portrait, phone landscape, iPad portrait). Measures the element's own box (padding included), so
 * a hit area made with padding counts; the label of a checkbox / radio counts for the input.
 */
const MIN = 44;

/**
 * Deliberate exceptions (selector → reason), matched with `Element.matches` and not measured.
 */
const EXCEPTIONS: Record<string, string> = {
  // WCAG 2.5.8 "inline" exception: links inside sentences/lists of prose (About's credits) keep the line
  // height of the text around them; padding them to 44 px would overlap the lines above and below.
  '.hlp-text a, .hlp-list a': 'inline links in About prose',
};

const VIEWPORTS = [
  { name: 'phone 360×740', width: 360, height: 740, screenshots: true },
  { name: 'landscape 844×390', width: 844, height: 390, screenshots: false },
  { name: 'iPad 768×1024', width: 768, height: 1024, screenshots: false },
];

interface Small {
  what: string;
  w: number;
  h: number;
}

/** Visible interactive elements under `root` smaller than 44×44 (exceptions applied). */
async function smallTargets(root: Locator): Promise<Small[]> {
  return root.evaluate(
    (el, { min, exceptions }) => {
      const sel =
        'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=option], [role=checkbox], [role=switch], [tabindex]:not([tabindex="-1"])';
      const out: { what: string; w: number; h: number }[] = [];
      const nodes = [el, ...Array.from(el.querySelectorAll<HTMLElement>(sel))].filter(
        (n): n is HTMLElement => n instanceof HTMLElement && n.matches(sel),
      );
      for (const n of nodes) {
        const st = getComputedStyle(n);
        if (st.visibility === 'hidden' || st.display === 'none' || n.closest('[inert]')) continue;
        let target: HTMLElement = n;
        if (n instanceof HTMLInputElement && (n.type === 'checkbox' || n.type === 'radio')) {
          target = n.closest('label') ?? n;
        } else if (n instanceof HTMLInputElement) {
          // The search pill focuses its input from anywhere on the pill (MOB-04): the pill is the target.
          target = n.closest<HTMLElement>('.nav-search-field') ?? n;
        }
        const r = target.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (exceptions.some((s) => n.matches(s))) continue;
        if (r.width >= min - 0.5 && r.height >= min - 0.5) continue;
        const label =
          n.getAttribute('aria-label') ??
          (n.textContent ?? '').trim().slice(0, 30) ??
          (n as HTMLInputElement).type;
        out.push({
          what: `${n.tagName.toLowerCase()}.${Array.from(n.classList).join('.')} "${label}"`,
          w: Math.round(r.width),
          h: Math.round(r.height),
        });
      }
      return out;
    },
    { min: MIN, exceptions: Object.keys(EXCEPTIONS) },
  );
}

/** Nothing sticks out of the viewport sideways, and the dialog fits on screen. */
async function expectFits(page: Page, dlg: Locator, vw: number, vh: number): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  const b = (await dlg.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(-1);
  expect(b.x + b.width).toBeLessThanOrEqual(vw + 1);
  expect(b.y + b.height).toBeLessThanOrEqual(vh + 1);
  // No child is wider than its dialog (a clipped button would be off-screen inside the panel).
  const over = await dlg.evaluate((d) => {
    const dr = d.getBoundingClientRect();
    return Array.from(d.querySelectorAll<HTMLElement>('button, input, select, a'))
      .filter((n) => {
        const r = n.getBoundingClientRect();
        return r.width > 0 && (r.left < dr.left - 1 || r.right > dr.right + 1);
      })
      .map((n) => n.textContent?.trim() || n.getAttribute('aria-label') || n.tagName);
  });
  expect(over, 'controls sticking out of the panel').toEqual([]);
}

async function check(root: Locator, where: string): Promise<void> {
  await expect(root).toBeVisible();
  // Wait for open animations (modals scale in from 0.96): measure the settled size.
  await root.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  expect.soft(await smallTargets(root), `tap targets < ${MIN} px in ${where}`).toEqual([]);
}

for (const vp of VIEWPORTS) {
  test.describe(`tap targets ${vp.name}`, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 1,
      userAgent: devices['Pixel 7'].userAgent,
    });

    test(`${vp.name}: HUD and panels have ≥${MIN} px tap targets (MOB-10)`, async ({ page }) => {
      const shot = async (name: string) => {
        if (vp.screenshots)
          await page.screenshot({ path: `docs/screenshots/tap-targets-${name}.png` });
      };
      await page.goto(`/?${CALM}&sound=0&to=VH&from=Scott%20Library`);
      await waitReady(page);

      // HUD: everything outside the panels (top bar, strip, card, modes, minimap, footer).
      await expect(page.locator('.nav-card')).toBeVisible();
      await check(page.locator('body'), 'the HUD with the destination card');
      await shot('hud');

      // My classes: empty list, add form, then a list row with its buttons, and the paste form.
      await page.getByRole('button', { name: /My classes/ }).tap();
      const cls = page.getByRole('dialog', { name: 'My classes' });
      await check(cls, 'My classes');
      await cls.getByRole('button', { name: '+ Add class' }).tap();
      await check(cls, 'the class form');
      await expectFits(page, cls, vp.width, vp.height);
      await shot('class-form');
      await cls.getByLabel('Course').fill('EECS 2030');
      await cls.getByLabel('Room').fill('CLH 110');
      await cls.getByLabel('Start', { exact: true }).fill('10:00');
      await cls.getByLabel('End', { exact: true }).fill('11:30');
      await cls.getByRole('button', { name: 'Add class', exact: true }).tap();
      await expect(cls.locator('.cls-list li')).toHaveCount(1);
      await check(cls, 'My classes with a class');
      await expectFits(page, cls, vp.width, vp.height);
      await shot('classes');
      await cls.getByRole('button', { name: 'Paste schedule' }).tap();
      await check(cls, 'the paste form');
      await cls.getByRole('button', { name: 'Cancel' }).tap();
      await cls.getByRole('button', { name: 'Close' }).tap();
      await expect(cls).toHaveCount(0);

      // Quests and Progress.
      for (const name of ['Quests', 'Progress']) {
        await page.getByRole('button', { name: new RegExp(name) }).tap();
        const dlg = page.getByRole('dialog', { name });
        await check(dlg, name);
        await expectFits(page, dlg, vp.width, vp.height);
        await shot(name.toLowerCase());
        await dlg.getByRole('button', { name: 'Close' }).tap();
        await expect(dlg).toHaveCount(0);
      }

      // Settings, Help, About (modals).
      await page.getByRole('button', { name: 'Settings', exact: true }).tap();
      const set = page.getByRole('dialog', { name: 'Settings' });
      await check(set, 'Settings');
      await shot('settings');
      await page.getByRole('button', { name: 'Close settings' }).tap();
      await expect(set).toHaveCount(0);

      await page.getByRole('button', { name: 'Help and controls' }).tap();
      const help = page.getByRole('dialog', { name: 'Help and controls' });
      await check(help, 'Help');
      await shot('help');
      await help.getByRole('button', { name: /About/ }).tap();
      const about = page.getByRole('dialog', { name: /About YorkU Navigator/ });
      await check(about, 'About');
      await about.getByRole('button', { name: 'Close' }).first().tap();
      await expect(about).toHaveCount(0);
    });
  });
}
