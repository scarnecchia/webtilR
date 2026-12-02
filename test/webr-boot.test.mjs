import { test, expect } from '@playwright/test';
import { canvasSnapshot, waitForDemo } from './tile-page.mjs';

test('webR boots under the tile policy and renders the fixed regression analysis', async ({ page }) => {
  const violations = [];
  await page.addInitScript(() => {
    globalThis.tilePolicyViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      globalThis.tilePolicyViolations.push(`${event.effectiveDirective}: ${event.blockedURI}`);
    });
  });
  page.on('pageerror', (error) => violations.push(error.message));
  await page.goto('/');
  const controls = await waitForDemo(page);
  expect((await canvasSnapshot(controls.plot)).nonBackground).toBeGreaterThan(100);
  expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(false);
  expect(await page.evaluate(() => globalThis.tilePolicyViolations)).toEqual([]);
  expect(violations).toEqual([]);
});

test('all tile responses, including failures, carry the replicated policy', async ({ request }) => {
  for (const path of ['/', '/webr/webr-worker.js', '/webr/parts.json', '/does-not-exist']) {
    const response = await request.get(path);
    expect(response.status()).toBe(path === '/does-not-exist' ? 404 : 200);
    const headers = response.headers();
    expect(headers['content-security-policy']).toContain("'wasm-unsafe-eval'");
    expect(headers['content-security-policy']).toContain('sandbox allow-downloads allow-forms allow-modals allow-same-origin allow-scripts');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['cross-origin-embedder-policy']).toBeUndefined();
  }
});
