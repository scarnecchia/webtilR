import { test, expect } from '@playwright/test';
import { runCode, waitForDemo } from './tile-page.mjs';

test('boot, demo and editor make only same-origin requests including worker fetches', async ({ page, context, baseURL }) => {
  const requests = [];
  const sockets = [];
  context.on('request', (request) => requests.push({ url: request.url(), worker: Boolean(request.serviceWorker()) }));
  page.on('websocket', (socket) => sockets.push(socket.url()));
  await page.goto('/');
  const controls = await waitForDemo(page);
  await runCode(controls, 'cat("Egress check complete\\n")\nprint(head(penguins, 3))\nhist(penguins$bill_length_mm)', 'Egress check complete');
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.some(({ url }) => new URL(url).pathname.includes('/webr/parts/')),
    'context must observe worker part downloads').toBe(true);
  const origin = new URL(baseURL).origin;
  expect(requests.filter(({ url }) => new URL(url).origin !== origin)).toEqual([]);
  expect(sockets).toEqual([]);
});
