// pattern: Imperative Shell
import { expect } from '@playwright/test';

export function tileControls(page) {
  return {
    status: page.getByRole('status'),
    output: page.getByRole('log', { name: 'R output' }),
    plot: page.getByRole('img', { name: 'R plot' }),
    editor: page.getByRole('textbox', { name: 'R code' }),
    run: page.getByRole('button', { name: 'Run', exact: true }),
    sankey: page.getByRole('button', { name: 'Demo #2' }),
    fallback: page.getByRole('region', { name: /precomputed analysis/i }),
  };
}

export async function waitForDemo(page) {
  const controls = tileControls(page);
  await expect(controls.status).toContainText(/R\s+4\..*ready/i);
  await expect(controls.output).toContainText('flipper_length_mm');
  await expect(controls.output).toContainText('Coefficients:');
  await expect(controls.run).toBeEnabled();
  return controls;
}

export async function canvasSnapshot(plot) {
  return plot.evaluate((canvas) => {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('plot must provide a 2D canvas');
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let nonBackground = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] > 0 && (pixels[i] < 245 || pixels[i + 1] < 245 || pixels[i + 2] < 245)) {
        nonBackground += 1;
      }
    }
    return { nonBackground, image: canvas.toDataURL() };
  });
}

export async function firstWasmPart(request) {
  const response = await request.get('/webr/parts.json');
  expect(response.ok()).toBe(true);
  const index = await response.json();
  const entry = Object.entries(index).find(([path]) => path.endsWith('.wasm'));
  expect(entry, 'parts.json must include a split wasm runtime').toBeTruthy();
  expect(entry[1].parts.length).toBeGreaterThan(0);
  return new URL(entry[1].parts[0], response.url()).pathname;
}

export async function runCode(controls, code, expectedOutput) {
  await controls.editor.fill(code);
  await controls.run.click();
  await expect(controls.output).toContainText(expectedOutput);
  await expect(controls.run).toBeEnabled();
}
