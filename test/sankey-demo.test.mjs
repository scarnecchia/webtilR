import { test, expect } from '@playwright/test';
import { waitForDemo, canvasSnapshot } from './tile-page.mjs';

test('the sankey demo button redraws the plot with species-to-island flows', async ({ page }) => {
  await page.goto('/');
  const controls = await waitForDemo(page);
  const before = await canvasSnapshot(controls.plot);

  await controls.sankey.click();
  await expect(controls.sankey).toBeDisabled();
  await expect(controls.sankey).toBeEnabled();
  await expect(controls.status).toContainText(/R\s+4\..*ready/i);
  await expect(page.getByText(/species.*island flows/i)).toBeVisible();
  // The demo button hands the exact generating code to the editor.
  await expect(controls.editor).toHaveValue(/library\(grid\)/);
  await expect(controls.editor).toHaveValue(/came in fluffer/);

  const after = await canvasSnapshot(controls.plot);
  expect(after.nonBackground).toBeGreaterThan(1000);
  expect(after.image).not.toBe(before.image);
});
