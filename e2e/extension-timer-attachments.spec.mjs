import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const widgetScript = await readFile(new URL('../extension/content.js', import.meta.url), 'utf8');

test.beforeEach(async ({ page }) => {
  await page.clock.install();
  await page.setContent('<main>Study page</main>');
  await page.evaluate(() => {
    // Expose the shadow root to Playwright while running the full content script.
    const attachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function () {
      return attachShadow.call(this, { mode: 'open' });
    };
    let timer = { startedAt: null, elapsedMs: 0, goalMinutes: 0, notified: false };
    window.chrome = {
      runtime: {
        id: 'ogefloat-test',
        getURL: () => 'data:image/png;base64,',
        onMessage: { addListener() {} },
        async sendMessage(message) {
          if (message.type === 'STUDY_TIMER') {
            if (message.action === 'set') timer.goalMinutes = message.goalMinutes;
            if (message.action === 'start') timer.startedAt = Date.now();
            if (message.action === 'pause') {
              timer.elapsedMs += Date.now() - timer.startedAt;
              timer.startedAt = null;
            }
            if (message.action === 'reset') {
              timer.startedAt = null;
              timer.elapsedMs = 0;
            }
          }
          return { ok: true, timer: { ...timer }, theme: 'light', vaultReady: true, subjects: [] };
        },
      },
      storage: { onChanged: { addListener() {} } },
    };
  });
  await page.addScriptTag({ content: widgetScript });
});

test('the countdown stays visible on the O after closing the panel', async ({ page }) => {
  const launcher = page.locator('.launcher');
  const badge = launcher.locator('.launcher-timer');
  const clock = launcher.locator('.launcher-clock');
  const logo = launcher.locator('img');
  await expect(badge).toBeHidden();
  await expect(clock).toBeHidden();
  await expect(logo).toBeVisible();
  await launcher.click();
  await page.getByRole('button', { name: 'Study timer' }).click();
  await page.getByRole('spinbutton', { name: 'Target (minutes)' }).fill('1');
  await page.getByRole('spinbutton', { name: 'Target (minutes)' }).blur();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close toolbelt' }).click();
  await expect(badge).toBeVisible();
  await expect(clock).toBeVisible();
  await expect(logo).toBeHidden();
  await expect(badge).toHaveText(/^(01:00|00:59)$/);
  await page.clock.runFor(13_000);
  await expect(badge).toHaveText(/^00:4\d$/);
  await expect(page.locator('#oge-floating-toolbelt-host')).toHaveCSS('opacity', '1');
  await launcher.click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Close toolbelt' }).click();
  await expect(clock).toBeHidden();
  await expect(logo).toBeVisible();
  await expect(badge).toBeVisible();
  await launcher.click();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.getByRole('button', { name: 'Close toolbelt' }).click();
  await expect(badge).toBeHidden();
});

test('image and image link are inserted at the original cursor', async ({ page }) => {
  await page.locator('.launcher').click();
  const note = page.getByRole('textbox', { name: 'Quick note' });
  await note.fill('Title\nbeforeafter');
  await note.evaluate(el => el.setSelectionRange(12, 12));
  await page.getByRole('button', { name: 'Add to note' }).click();
  await page.getByRole('button', { name: 'Add image' }).click();
  await expect(note).toHaveValue('Title\nbefore\n<camera/>\nafter');
  await expect(note).toBeFocused();
  await note.evaluate(el => el.setSelectionRange(5, 5));
  await page.getByRole('button', { name: 'Add to note' }).click();
  await page.getByRole('button', { name: 'Add link', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Image link' });
  await input.fill('http://example.com/photo.png');
  await page.getByRole('button', { name: 'Insert link' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter a valid HTTPS image link.');
  await expect(note).toHaveValue('Title\nbefore\n<camera/>\nafter');
  await input.fill('https://example.com/photo.png?size=1&format=png');
  await page.getByRole('button', { name: 'Insert link' }).click();
  const inserted = 'Title\n<image src="https://example.com/photo.png?size=1&format=png"/>\n';
  await expect(note).toHaveValue(inserted + 'before\n<camera/>\nafter');
  await expect(note).toBeFocused();
  expect(await note.evaluate(el => el.selectionStart)).toBe(inserted.length);
});
