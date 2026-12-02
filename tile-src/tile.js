// pattern: Imperative Shell
// Coordinates the local R runtime, its filesystem, and the tile's DOM.

const tile = document.querySelector('#tile');
const status = document.querySelector('#status');
const runButton = document.querySelector('#run');
const sankeyButton = document.querySelector('#sankey');
const editor = document.querySelector('#code');
const output = document.querySelector('#output');
const canvas = document.querySelector('#plot');
const caption = document.querySelector('#plot-caption');
const context = canvas.getContext('2d');
const BOOT_TIMEOUT_MS = 150_000;
const DEMO = 'pg <- na.omit(penguins); fit <- lm(bill_length_mm ~ flipper_length_mm, data=pg); print(summary(fit)); plot(bill_length_mm ~ flipper_length_mm, data=pg, xlab="Flipper length (mm)", ylab="Bill length (mm)"); abline(fit)';
// Sankey drawn with bundled base R + grid only: dedicated sankey packages are
// not vendored and network installs are banned. Ribbons are filled polygons
// whose edges are cubic Beziers with control points at the horizontal midpoint.
const SANKEY = `library(grid)
pg <- na.omit(penguins)
tab <- table(pg$species, pg$island)
# One playful extra penguin "came in fluffer": it hangs below the islands.
tab <- cbind(tab, "came in fluffer" = c(0, 0, 1))
sp <- rownames(tab); isl <- colnames(tab)
N <- sum(tab)
spH <- setNames(0.75 * as.numeric(rowSums(tab)) / N, sp)
isH <- setNames(0.75 * as.numeric(colSums(tab)) / N, isl)
top0 <- 0.92; gap <- 0.03
spY <- spH; y <- top0
for (s in sp) { spY[s] <- y; y <- y - spH[s] - gap }
isY <- isH; y <- top0
for (k in isl) {
  drop <- if (k == "came in fluffer") 0.05 else 0
  isY[k] <- y - drop; y <- isY[k] - isH[k] - gap
}
cols <- setNames(c("#e69f00","#56b4e9","#009e73","#cc79a7")[seq_along(sp)], sp)
ribbon <- function(x0, x1, t0, b0, t1, b1, col) {
  t <- seq(0, 1, length.out = 30)
  xx <- (1-t)^3*x0 + 3*(1-t)^2*t*(x0+x1)/2 + 3*(1-t)*t^2*(x0+x1)/2 + t^3*x1
  yt <- (1-t)^3*t0 + 3*(1-t)^2*t*t0 + 3*(1-t)*t^2*t1 + t^3*t1
  yb <- (1-t)^3*b0 + 3*(1-t)^2*t*b0 + 3*(1-t)*t^2*b1 + t^3*b1
  grid.polygon(x = unit(c(xx, rev(xx)), "npc"), y = unit(c(yt, rev(yb)), "npc"),
               gp = gpar(fill = col, col = NA))
}
spOff <- spY; isOff <- isY
for (s in sp) for (k in isl) {
  n <- tab[s, k]; if (n == 0) next
  h0 <- spH[s] * n / sum(tab[s, ]); h1 <- isH[k] * n / sum(tab[, k])
  ribbon(0.24, 0.76, spOff[s], spOff[s]-h0, isOff[k], isOff[k]-h1, adjustcolor(cols[s], 0.55))
  spOff[s] <- spOff[s] - h0; isOff[k] <- isOff[k] - h1
}
for (s in sp) {
  grid.rect(x = 0.24, y = spY[s]-spH[s]/2, width = 0.015, height = spH[s], just = "centre", gp = gpar(fill = cols[s], col = NA))
  grid.text(paste0(s, " (", sum(tab[s,]), ")"), x = 0.225, y = spY[s]-spH[s]/2, just = "right", gp = gpar(fontsize = 9))
}
for (k in isl) {
  grid.rect(x = 0.76, y = isY[k]-isH[k]/2, width = 0.015, height = isH[k], just = "centre", gp = gpar(fill = "grey40", col = NA))
  grid.text(paste0(k, " (", sum(tab[, k]), ")"), x = 0.775, y = isY[k]-isH[k]/2, just = "left", gp = gpar(fontsize = 9))
}
grid.text("Complete penguin records: species -> island", x = 0.5, y = 0.985, gp = gpar(fontsize = 10, fontface = "bold"))`;
let webR;
let shelter;
let readyLabel = 'R ready';
let failed = false;
let busy = true;
let bootTimer;

function appendOutput(text, isError = false) {
  const entry = document.createElement('span');
  entry.textContent = `${text}\n`;
  if (isError) entry.className = 'stderr error';
  output.append(entry);
  output.scrollTop = output.scrollHeight;
}

function setStatus(text, isError = false) {
  status.textContent = text;
  status.dataset.error = String(isError);
}

function showFallback(error) {
  if (failed) return;
  failed = true;
  busy = false;
  clearTimeout(bootTimer);
  tile.dataset.state = 'failed';
  tile.setAttribute('aria-busy', 'false');
  runButton.disabled = true;
  sankeyButton.disabled = true;
  editor.disabled = true;
  document.querySelector('#fallback').hidden = false;
  document.querySelector('#results').hidden = true;
  const reason = error instanceof Error ? error.message : String(error);
  setStatus(`R failed to start: ${reason}. Showing saved analysis (not live).`, true);
  // PostMessage R cannot be interrupted. Closing the failed runtime also
  // prevents a late initialization result from replacing the fallback.
  if (webR) webR.close();
}

async function capture(code, { display = true } = {}) {
  let result;
  let hasErrors = false;
  try {
    result = await shelter.captureR(code, {
      captureGraphics: { width: canvas.width, height: canvas.height },
      withAutoprint: false,
    });
    if (failed) return false;
    if (display) {
      for (const entry of result.output) {
        if (entry.type === 'stdout' || entry.type === 'stderr') {
          appendOutput(entry.data, entry.type === 'stderr');
        } else if (entry.type === 'error' || entry.type === 'warning' || entry.type === 'message') {
          const message = await entry.data.get('message');
          appendOutput(await message.toString(), entry.type !== 'message');
          if (entry.type === 'error') hasErrors = true;
        }
      }
      for (const image of result.images) {
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
      }
    } else {
      for (const entry of result.output) {
        if (entry.type === 'error') {
          const message = await entry.data.get('message');
          throw new Error(await message.toString());
        }
      }
    }
    return hasErrors;
  } finally {
    try {
      for (const image of result?.images ?? []) image.close();
    } finally {
      await shelter.purge();
    }
  }
}

async function boot() {
  bootTimer = setTimeout(() => {
    showFallback(new Error('boot timed out after 150 seconds; reload to retry'));
  }, BOOT_TIMEOUT_MS);
  try {
    if (!context) throw new Error('canvas graphics are unavailable');
    const { WebR, ChannelType } = await import('/webr/webr.mjs');
    if (failed) return;
    webR = new WebR({ baseUrl: '/webr/', channelType: ChannelType.PostMessage });
    await webR.init();
    if (failed) return;
    shelter = await new webR.Shelter();
    if (failed) return;
    setStatus('R started · loading bundled penguins data…');
    const response = await fetch('/data/penguins.csv');
    if (!response.ok) throw new Error(`penguins data returned ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (failed) return;
    if (!bytes.length) throw new Error('penguins data is empty');
    await webR.FS.writeFile('/penguins.csv', bytes);
    await capture('penguins <- read.csv("/penguins.csv")', { display: false });
    if (failed) return;
    const version = await webR.evalRString('as.character(getRversion())');
    readyLabel = `R ${version} ready`;
    output.replaceChildren();
    setStatus('Running the bundled analysis…');
    const hasErrors = await capture(DEMO);
    if (failed) return;
    if (hasErrors) throw new Error('the bundled analysis failed');
    caption.textContent = 'Bill length vs. flipper length · complete records, fitted line';
    clearTimeout(bootTimer);
    busy = false;
    tile.dataset.state = 'ready';
    tile.setAttribute('aria-busy', 'false');
    editor.disabled = false;
    runButton.disabled = false;
    sankeyButton.disabled = false;
    setStatus(readyLabel);
  } catch (error) {
    showFallback(error);
  }
}

document.querySelector('#editor-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy || failed || !shelter) return;
  if (!editor.value.trim()) {
    setStatus('Enter some R code before running.', true);
    editor.focus();
    return;
  }
  busy = true;
  runButton.disabled = true;
  runButton.textContent = 'Running…';
  editor.readOnly = true;
  tile.dataset.state = 'running';
  tile.setAttribute('aria-busy', 'true');
  output.replaceChildren();
  setStatus('Running R…');
  try {
    const hasErrors = await capture(editor.value);
    caption.textContent = 'Latest R plot · retained when your code does not draw a new plot';
    setStatus(hasErrors ? 'R error · edit your code and run again.' : readyLabel, hasErrors);
  } catch (error) {
    appendOutput(error instanceof Error ? error.message : String(error), true);
    setStatus('R error · edit your code and run again.', true);
  } finally {
    busy = false;
    editor.readOnly = false;
    runButton.disabled = false;
    runButton.textContent = 'Run';
    tile.dataset.state = 'ready';
    tile.setAttribute('aria-busy', 'false');
  }
});

sankeyButton.addEventListener('click', async () => {
  if (busy || failed || !shelter) return;
  editor.value = SANKEY;
  busy = true;
  sankeyButton.disabled = true;
  runButton.disabled = true;
  tile.dataset.state = 'running';
  tile.setAttribute('aria-busy', 'true');
  output.replaceChildren();
  setStatus('Running the sankey demo…');
  try {
    const hasErrors = await capture(SANKEY);
    caption.textContent = 'Species → island flows · complete penguin records, ribbon width = penguins';
    setStatus(hasErrors ? 'R error · the sankey demo failed.' : readyLabel, hasErrors);
  } catch (error) {
    appendOutput(error instanceof Error ? error.message : String(error), true);
    setStatus('R error · the sankey demo failed.', true);
  } finally {
    busy = false;
    sankeyButton.disabled = false;
    runButton.disabled = false;
    tile.dataset.state = 'ready';
    tile.setAttribute('aria-busy', 'false');
  }
});

void boot();
