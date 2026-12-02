import { test, expect } from '@playwright/test';
import { runCode, waitForDemo } from './tile-page.mjs';

// Injected independently of the app, before page scripts and worker bootstrap.
function installRestrictions() {
  const violations = [];
  Object.defineProperty(globalThis, '__tilePolicyViolations', { value: violations });
  function guardXHR(Constructor) {
    const open = Constructor.prototype.open;
    Constructor.prototype.open = function (method, url, async = true, ...rest) {
      if (!async) {
        violations.push('synchronous XHR');
        throw new DOMException('test policy forbids synchronous XHR', 'SecurityError');
      }
      return open.call(this, method, url, async, ...rest);
    };
    return Constructor;
  }
  let guardedXHR = guardXHR(globalThis.XMLHttpRequest);
  // The runtime replaces XHR; guard its replacement before any caller can use it.
  Object.defineProperty(globalThis, 'XMLHttpRequest', {
    get: () => guardedXHR,
    set: (Constructor) => { guardedXHR = guardXHR(Constructor); },
  });
  for (const name of ['Worker', 'SharedWorker']) {
    if (typeof globalThis[name] !== 'function') continue;
    const NativeWorker = globalThis[name];
    globalThis[name] = new Proxy(NativeWorker, {
      construct(target, args) {
        const url = new URL(args[0], globalThis.location.href);
        if (url.protocol === 'blob:' || url.protocol === 'data:') {
          violations.push(`${name} ${url.protocol}`);
          throw new DOMException('test policy requires file-backed workers', 'SecurityError');
        }
        return Reflect.construct(target, args);
      },
    });
  }
}

function probeRestrictions() {
  const rejected = [];
  const attempts = [
    () => new XMLHttpRequest().open('GET', '/index.html', false),
    () => new Worker('blob:https://example.invalid/forbidden'),
    () => new Worker('data:text/javascript,postMessage(1)'),
  ];
  for (const attempt of attempts) {
    try {
      const result = attempt();
      result?.terminate();
      rejected.push(false);
    } catch (error) {
      rejected.push(error.name === 'SecurityError' && error.message.startsWith('test policy'));
    }
  }
  return rejected;
}

test('boot and editor work with independent synchronous XHR and inline-worker restrictions', async ({ page }) => {
  await page.addInitScript(installRestrictions);
  let guardedWorkers = 0;
  await page.route('**/webr/webr-worker.js', async (route) => {
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    guardedWorkers += 1;
    await route.fulfill({
      response,
      body: `(${installRestrictions.toString()})();\n${await response.text()}`,
    });
  });
  const workers = [];
  page.on('worker', (worker) => workers.push(worker));
  await page.goto('/');
  const controls = await waitForDemo(page);
  await runCode(controls, [
    'library(splines)',
    'basis <- bs(c(1, 2, 3, 4, 5), df = 3)',
    'stopifnot(identical(dim(basis), c(5L, 3L)), all(is.finite(basis)))',
    'cat("Bundled splines package ready\\n")',
    'print(head(penguins, 3))',
    'hist(penguins$bill_length_mm)',
  ].join('\n'), 'Bundled splines package ready');
  await expect(controls.output).toContainText('Adelie');
  await expect(controls.fallback).toBeHidden();
  expect(guardedWorkers, 'the real runtime worker must receive the independent guard').toBe(1);
  expect(workers).toHaveLength(1);
  for (const realm of [page, ...workers]) {
    expect(await realm.evaluate(() => globalThis.__tilePolicyViolations),
      'normal boot and editor must never attempt forbidden APIs').toEqual([]);
    expect(await realm.evaluate(probeRestrictions),
      'the guard must actively reject all three forbidden operations in each realm').toEqual([true, true, true]);
  }
});
