import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('anonymous registration renders without OAuth or database access', async ({ page }) => {
  const response = await page.goto('/register');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: /keep what matters/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /continue with google/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /continue with github/i })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /email address/i })).toBeVisible();
  await expect(page.getByLabel('OgeNotes password')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle(/OgeNotes/);
});

test('retro sign-in preserves accessible providers and password form on desktop and mobile', async ({ page }) => {
  await page.goto('/register');
  await expect(page.locator('.oge-retro-stage')).toBeVisible();
  await expect(page.getByRole('heading', { name: /your ideas are waiting/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /continue with google/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /continue with github/i })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /email address/i })).toBeVisible();
  await expect(page.getByLabel('OgeNotes password')).toBeVisible();
  await expect(page.getByRole('button', { name: /sign in with password/i })).toBeEnabled();
  const sizes = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(sizes.document).toBeLessThanOrEqual(sizes.viewport + 1);
});

test('the public tutorial is discoverable and its extension download works without signing in', async ({ page, request }) => {
  await page.goto('/register');
  const footer = page.getByRole('navigation', { name: 'Legal and support' });
  await footer.getByRole('link', { name: 'Tutorial' }).click();
  await expect(page).toHaveURL(/\/tutorial$/);
  await expect(page.getByRole('heading', { name: 'Oge tutorial' })).toBeVisible();
  const topics = page.getByRole('navigation', { name: 'On this page' });
  await expect(topics.getByRole('link')).toHaveText(['Notes', 'OgeFloat', 'Learning Tracks', 'Revision & Study', 'Study Calendar']);
  await topics.getByRole('link', { name: 'OgeFloat' }).click();
  await expect(page).toHaveURL(/\/tutorial#ogefloat$/);
  await expect(page.getByRole('heading', { name: 'OgeFloat' })).toBeInViewport();
  await expect(page.getByRole('link', { name: 'Open Study Calendar' })).toHaveAttribute('href', '/calendar');
  const download = page.getByRole('link', { name: 'Download OgeFloat' });
  const path = await download.getAttribute('href');
  expect(path).toBe('/downloads/ogefloat.zip');
  const archive = await request.get(path, { maxRedirects: 0 });
  expect(archive.status()).toBe(200);
  expect((await archive.body()).subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  const viewport = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    contents: document.documentElement.scrollWidth,
  }));
  expect(viewport.contents).toBeLessThanOrEqual(viewport.width + 1);
});

test('the notification bell shows the current OgeFloat release and remembers it after reading', async ({ page }) => {
  const { version } = JSON.parse(await readFile(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
  await page.addInitScript(() => {
    const key = 'oge:read-announcements';
    if (localStorage.getItem(key) === null) localStorage.setItem(key, '["ogefloat-0.2.7"]');
  });
  await page.goto('/tutorial');
  const bell = page.getByRole('button', { name: 'Notifications, unread updates' });
  await expect(bell).toBeVisible();
  await bell.click();
  const seenBell = page.getByRole('button', { name: 'Notifications', exact: true });
  await expect(seenBell).toHaveAttribute('aria-expanded', 'true');
  const updates = page.getByRole('region', { name: 'Notifications' });
  await expect(updates.getByRole('heading', { name: 'OgeFloat update available' })).toBeVisible();
  await expect(updates.getByText('Version ' + version)).toBeVisible();
  await expect(updates.getByRole('link', { name: 'Download update' })).toHaveAttribute('href', '/downloads/ogefloat.zip');
  const box = await updates.boundingBox();
  const viewportWidth = await page.evaluate(() => document.documentElement.clientWidth);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth);
  await page.keyboard.press('Escape');
  await expect(updates).toBeHidden();
  await expect(seenBell).toBeFocused();
  await page.reload();
  await expect(seenBell).toBeVisible();
  await expect(seenBell).toHaveAttribute('aria-expanded', 'false');
  await seenBell.click();
  await page.mouse.click(2, 120);
  await expect(updates).toBeHidden();
});

test('private pages redirect anonymous browsers back to registration', async ({ page }) => {
  for (const path of ['/', '/notes', '/settings', '/profile', '/saved-links', '/airnotes', '/chatgpt']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByRole('button', { name: /continue with google/i })).toBeVisible();
  }
});

test('private APIs do not allow an anonymous successful response', async ({ request }) => {
  for (const path of ['/api/notes', '/api/subjects', '/api/backup', '/api/quick-notes']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect([301, 302, 303, 307, 308, 401, 403], path).toContain(response.status());
    if (response.status() >= 300 && response.status() < 400) {
      const location = new URL(response.headers()['location'], 'http://127.0.0.1:3100');
      expect(location.pathname).toBe('/register');
    }
  }
});

test('registration page emits baseline security headers without CSP enforcement', async ({ request }) => {
  const response = await request.get('/register');
  expect(response.status()).toBe(200);
  const headers = response.headers();
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['content-security-policy-report-only']).toContain("default-src 'self'");
  expect(headers['content-security-policy']).toBeUndefined();
});

test('registration stays within viewport and avoids horizontal overflow', async ({ page }) => {
  await page.goto('/register');
  await page.evaluate(() => document.fonts.ready);
  const sizes = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth,
  }));
  expect(sizes.page).toBeLessThanOrEqual(sizes.viewport + 1);
  await expect(page.getByRole('button', { name: /continue with google/i })).toBeInViewport();
});

// Inspect report-only CSP on an actual production build, without collecting
// document URLs, referrers, source code, or credential-bearing blocked URLs.
test('registration records sanitized report-only CSP compatibility signals', async ({ page }) => {
  await page.addInitScript(() => {
    window.__ogeCspDiagnostics = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      const blockedType = event.blockedURI === 'inline' ? 'inline'
        : event.blockedURI === 'eval' ? 'eval'
          : event.blockedURI === 'data' ? 'data' : 'other';
      window.__ogeCspDiagnostics.push({
        directive: event.effectiveDirective,
        disposition: event.disposition,
        blockedType,
      });
    });
  });
  await page.goto('/register');
  await expect(page.getByRole('button', { name: /continue with google/i })).toBeVisible();
  const reports = await page.evaluate(() => window.__ogeCspDiagnostics || []);
  const summary = [...new Set(reports.map((report) =>
    report.directive + ':' + report.blockedType + ':' + report.disposition))].sort();
  // This is diagnostic telemetry; do not assert that violations must remain.
  console.log('[CSP diagnostic] ' + (summary.join(', ') || 'no violations observed'));
  expect(reports.every((report) => report.disposition === 'report')).toBe(true);
});

// Nonce prototype contract: a fresh report-only header must authorize every
// inline script on the production-rendered registration page.
test('registration inline scripts carry the response CSP nonce', async ({ page }) => {
  const response = await page.goto('/register');
  expect(response?.status()).toBe(200);
  const policy = response.headers()['content-security-policy-report-only'] || '';
  const nonce = policy.match(/'nonce-([A-Za-z0-9+/_=-]+)'/)?.[1];
  expect(nonce, 'response must include a CSP nonce').toBeTruthy();
  const scriptStats = await page.evaluate(() => {
    const scripts = [...document.querySelectorAll('script:not([src])')];
    return { total: scripts.length, withoutNonce: scripts.filter((script) => !script.nonce).length,
      mismatched: scripts.filter((script) => script.nonce && script.nonce !== document.querySelector('script[nonce]')?.nonce).length };
  });
  console.log('[Nonce diagnostic] inline count=' + scriptStats.total + ', missing=' + scriptStats.withoutNonce + ', mismatch=' + scriptStats.mismatched);
  expect(scriptStats.withoutNonce).toBe(0);
  expect(scriptStats.mismatched).toBe(0);
});


test('separate registration responses use distinct nonces without enabling CSP enforcement', async ({ request }) => {
  const first = await request.get('/register');
  const second = await request.get('/register');
  expect(first.status()).toBe(200);
  expect(second.status()).toBe(200);
  const getNonce = (response) => (response.headers()['content-security-policy-report-only'] || '')
    .match(/'nonce-([A-Za-z0-9+/_=-]+)'/)?.[1];
  expect(getNonce(first)).toBeTruthy();
  expect(getNonce(second)).toBeTruthy();
  expect(getNonce(first)).not.toBe(getNonce(second));
  expect(first.headers()['content-security-policy']).toBeUndefined();
  expect(second.headers()['content-security-policy']).toBeUndefined();
});


test('nonce rotates across full navigations and all inline scripts match each response', async ({ page }) => {
  const values = [];
  for (const path of ['/register', '/notes', '/register']) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByRole('button', { name: /continue with google/i })).toBeVisible();

    const header = response.headers()['content-security-policy-report-only'] || '';
    const nonce = header.match(/'nonce-([A-Za-z0-9+/_=-]+)'/)?.[1];
    expect(nonce, 'the rendered page should carry a report-only CSP nonce').toBeTruthy();
    expect(response.headers()['content-security-policy']).toBeUndefined();

    const counts = await page.evaluate((currentNonce) => {
      const scripts = [...document.querySelectorAll('script:not([src])')];
      return {
        total: scripts.length,
        missing: scripts.filter((script) => !script.nonce).length,
        mismatched: scripts.filter((script) => script.nonce && script.nonce !== currentNonce).length,
      };
    }, nonce);
    expect(counts.total).toBeGreaterThan(0);
    expect(counts.missing).toBe(0);
    expect(counts.mismatched).toBe(0);
    values.push(nonce);
  }
  expect(new Set(values).size).toBe(values.length);
});


test('client-supplied nonce cannot select the server CSP nonce', async ({ request }) => {
  const attackerNonce = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const result = await request.get('/register', {
    headers: { 'x-nonce': attackerNonce },
  });
  expect(result.status()).toBe(200);
  const policy = result.headers()['content-security-policy-report-only'] || '';
  const effectiveNonce = policy.match(/'nonce-([A-Za-z0-9+/_=-]+)'/)?.[1];
  expect(effectiveNonce).toBeTruthy();
  expect(effectiveNonce).not.toBe(attackerNonce);
  expect(result.headers()['content-security-policy']).toBeUndefined();
});


test('public legal pages are accessible before sign-in and fit desktop/mobile', async ({ page }) => {
  await page.goto('/register');
  const legalNav = page.getByRole('navigation', { name: 'Legal and support' });
  for (const [name, path] of [['Privacy Policy', '/privacy'], ['Terms of Use', '/terms'], ['Support', '/support']]) {
    await expect(legalNav.getByRole('link', { name })).toHaveAttribute('href', path);
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe(path);
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Legal and support' })).toBeVisible();
    const sizes = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
    }));
    expect(sizes.document).toBeLessThanOrEqual(sizes.viewport + 1);
  }
});

test('ogenotes listing website identifies the plugin and publisher without sign-in', async ({ page }) => {
  const response = await page.goto('/ogenotes');
  expect(response?.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe('/ogenotes');
  await expect(page.getByRole('heading', { name: 'ogenotes', level: 1, exact: true })).toBeVisible();
  await expect(page.locator('.oge-section-kicker')).toHaveText('DEVELOPED BY NIKHIL');
  await expect(page.getByText('The plugin is currently in private testing. Its public directory release is being prepared.')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Legal and support' })).toBeVisible();
  const sizes = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(sizes.document).toBeLessThanOrEqual(sizes.viewport + 1);
});


test('shared footer stays compact and exposes legal links', async ({ page }) => {
  await page.goto('/register');
  const footer = page.locator('footer.oge-site-footer');
  await expect(footer).toHaveCount(1);
  await expect(footer.getByText('© 2026 Oge', { exact: true })).toBeVisible();
  await expect(footer.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
  await expect(footer.getByRole('link', { name: 'Terms of Use' })).toHaveAttribute('href', '/terms');
  await expect(footer.getByRole('link', { name: 'Support' })).toHaveAttribute('href', '/support');
  const dimensions = await footer.boundingBox();
  expect(dimensions?.height).toBeLessThan(100);
});


test('Oge artwork remains visible in both themes on public headers and footer', async ({ page }) => {
  await page.goto('/register');
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => localStorage.setItem('theme', value), theme);
    for (const path of ['/register', '/privacy']) {
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const marks = page.locator('header .oge-artwork-mark, footer .oge-artwork-mark');
      await expect(marks).toHaveCount(2);
      for (const mark of await marks.all()) {
        await expect(mark).toBeVisible();
        await expect(mark).toHaveCSS('background-image', /url\(.*oge-favicon\.png.*\)/);
      }
    }
  }
});


test('mobile workspace dock is never shown on anonymous public routes', async ({ page }) => {
  for (const path of ['/register', '/privacy', '/terms', '/support']) {
    await page.goto(path);
    await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toHaveCount(0);
  }
  await page.goto('/notes');
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toHaveCount(0);
});


test('explicit light theme survives navigation, remount and reload', async ({ page }) => {
  await page.goto('/privacy');
  await page.evaluate(() => localStorage.setItem('theme', 'dark'));
  await page.reload();
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('navigation', { name: 'Legal and support' }).getByRole('link', { name: 'Terms of Use' }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.getByRole('button', { name: 'Switch to dark mode' })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light');
});
