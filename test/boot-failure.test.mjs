import { test, expect } from '@playwright/test';
import { firstWasmPart, tileControls } from './tile-page.mjs';

test('a missing required wasm part shows a clearly non-live fallback with Run disabled', async ({ page, context, request }) => {
  const part = await firstWasmPart(request);
  let intercepted = 0;
  await context.route((url) => url.pathname === part, async (route) => {
    intercepted += 1;
    await route.fulfill({ status: 404, contentType: 'text/plain', body: 'required part deliberately missing' });
  });
  await page.goto('/');
  const controls = tileControls(page);
  await expect(controls.fallback).toBeVisible();
  await expect(controls.fallback).toContainText(/not.live|non.live|not running live/i);
  await expect(controls.status).toContainText(/fail|unavailable|error|timed out/i);
  await expect(controls.run).toBeDisabled();
  // Demo #2 lives in the header, so it stays visible but disabled in the fallback.
  await expect(controls.sankey).toBeDisabled();
  expect(intercepted).toBeGreaterThan(0);
});
