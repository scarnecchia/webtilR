import { test, expect } from '@playwright/test';
import { canvasSnapshot, runCode, waitForDemo } from './tile-page.mjs';

test('editor prints penguins, changes the plot, and recovers after an R error', async ({ page }) => {
  await page.goto('/');
  const controls = await waitForDemo(page);
  const before = await canvasSnapshot(controls.plot);
  await runCode(controls, 'print(head(penguins, 3))\nhist(penguins$bill_length_mm)', 'Adelie');
  await expect(controls.output).toContainText('Torgersen');
  await expect.poll(async () => (await canvasSnapshot(controls.plot)).image).not.toBe(before.image);
  expect((await canvasSnapshot(controls.plot)).nonBackground).toBeGreaterThan(100);

  await runCode(controls, 'stop("boom")', 'boom');
  const errorIsRed = await controls.output.evaluate((output) => {
    const candidates = [output, ...output.querySelectorAll('*')].filter((element) => element.textContent.includes('boom'));
    return candidates.some((element) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      context.fillStyle = getComputedStyle(element).color;
      context.fillRect(0, 0, 1, 1);
      const channels = context.getImageData(0, 0, 1, 1).data;
      return channels[0] > channels[1] * 1.3 && channels[0] > channels[2] * 1.3;
    });
  });
  expect(errorIsRed, 'R errors must be visibly red').toBe(true);
  await runCode(controls, 'cat("Recovered after error\\n")\nprint(nrow(penguins))', 'Recovered after error');
  await expect(controls.output).toContainText('344');
});
