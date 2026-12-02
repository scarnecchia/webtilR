import { test, expect } from '@playwright/test';
import { firstWasmPart, waitForDemo, tileControls } from './tile-page.mjs';

test('a delayed worker part still completes the real WebR.init exactly once', async ({ page, context, request }) => {
  const part = await firstWasmPart(request);
  let intercepted = 0;
  let releasePart;
  const deliveryGate = new Promise((resolve) => { releasePart = resolve; });
  await context.route((url) => url.pathname === part, async (route) => {
    intercepted += 1;
    await deliveryGate;
    await route.continue();
  });
  // Wrap the public API before the served app runs, preserving the actual runtime.
  // No production test hook is needed to observe init calls and resolutions.
  await context.route('**/tile.js', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    await route.fulfill({ response, body: `import { WebR as WebRForTest } from '/webr/webr.mjs';\nconst originalInitForTest = WebRForTest.prototype.init;\nWebRForTest.prototype.init = async function (...args) {\n  globalThis.webRInitCallsForTest = (globalThis.webRInitCallsForTest || 0) + 1;\n  const result = await originalInitForTest.apply(this, args);\n  globalThis.webRInitCompletionsForTest = (globalThis.webRInitCompletionsForTest || 0) + 1;\n  return result;\n};\n${source}` });
  });
  try {
    await page.goto('/');
    await expect.poll(() => intercepted).toBe(1);
    await expect(tileControls(page).run).toBeDisabled();
    expect(await page.evaluate(() => globalThis.webRInitCompletionsForTest || 0)).toBe(0);
    // This delay is the injected slow-network condition, not a readiness wait.
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    releasePart();
    await waitForDemo(page);
    expect(await page.evaluate(() => globalThis.webRInitCallsForTest)).toBe(1);
    expect(await page.evaluate(() => globalThis.webRInitCompletionsForTest)).toBe(1);
    expect(intercepted).toBe(1);
  } finally {
    releasePart();
  }
});
