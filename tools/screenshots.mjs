// Screenshots of the prototype for the paper + interaction timings.
//   node tools/screenshots.mjs
// Needs Microsoft Edge (or set BROWSER to a Chrome/Chromium executable).
// Writes paper/figures/fig_app_default.png, fig_app_selection.png, fig_app_compare.png and
// data/qa/qa_performance.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIG = path.join(ROOT, "paper", "figures");
const BROWSER = process.env.BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const APP = pathToFileURL(path.join(ROOT, "app", "index.html")).href;
fs.mkdirSync(FIG, { recursive: true });

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const nextFrames = "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))";

const browser = await puppeteer.launch({ executablePath: BROWSER, headless: true, args: ["--allow-file-access-from-files"] });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900, deviceScaleFactor: 2 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));

// --- load time: navigation start -> map polygons and ranking drawn ---------------
const loads = [];
for (let k = 0; k < 5; k++) {
  await page.goto(APP, { waitUntil: "load" });
  await page.waitForSelector("#map path", { timeout: 15000 });
  await page.waitForSelector("#rank g.row", { timeout: 15000 });
  loads.push(await page.evaluate(`(async () => { await ${nextFrames}; return performance.now(); })()`));
}
await page.screenshot({ path: path.join(FIG, "fig_app_default.png") });

// Ranking shown for the default period (checked against pandas by the caller)
const top3 = await page.$$eval("#rank g.row text.name", (els) => els.slice(0, 3).map((e) => e.textContent));

// --- selection latency: search a canton, wait two frames ------------------------
const selectMs = [];
for (const name of ["Durán", "Quito", "Machala", "Cuenca", "Esmeraldas", "Puebloviejo", "Manta"]) {
  selectMs.push(await page.evaluate(`(async () => {
    const el = document.getElementById("canton-search");
    const t0 = performance.now();
    el.value = ${JSON.stringify(name)};
    el.dispatchEvent(new Event("input", { bubbles: true }));
    await ${nextFrames};
    return performance.now() - t0;
  })()`));
}

// --- period change latency: preset buttons, all views recomputed ----------------
const periodMs = [];
for (let k = 0; k < 3; k++) {
  for (const label of ["2014–19", "2020–22", "2023–25", "All"]) {
    periodMs.push(await page.evaluate(`(async () => {
      const b = [...document.querySelectorAll("#presets button")].find((x) => x.textContent === ${JSON.stringify(label)});
      const t0 = performance.now(); b.click(); await ${nextFrames}; return performance.now() - t0;
    })()`));
  }
}

// --- figure 2: Durán selected, groups on the map, event layer, default period ----
await page.goto(APP, { waitUntil: "load" });
await page.waitForSelector("#rank g.row");
await page.evaluate(`(async () => {
  const el = document.getElementById("canton-search");
  el.value = "Durán"; el.dispatchEvent(new Event("input", { bubbles: true }));
  document.querySelector('.seg [data-mode="group"]').click();
  const d = document.getElementById("toggle-density"); d.checked = true; d.dispatchEvent(new Event("change"));
  await new Promise((r) => setTimeout(r, 1200));
})()`);
await page.screenshot({ path: path.join(FIG, "fig_app_selection.png") });

// --- comparison mode: latency of adding a canton, then figure 3 -----------------
// Four neighbouring cantons of the Guayaquil conurbation, default period, rate map, event layer off.
const COMPARED = ["Guayaquil", "Durán", "Samborondón", "Daule"];
await page.goto(APP, { waitUntil: "load" });
await page.waitForSelector("#rank g.row");
await page.click("#compare-toggle");
const compareMs = [];
for (const name of COMPARED) {
  compareMs.push(await page.evaluate(`(async () => {
    const el = document.getElementById("canton-search");
    const t0 = performance.now();
    el.value = ${JSON.stringify(name)};
    el.dispatchEvent(new Event("input", { bubbles: true }));
    await ${nextFrames};
    return performance.now() - t0;
  })()`));
}
await page.evaluate(`new Promise((r) => setTimeout(r, 1200))`);
await page.screenshot({ path: path.join(FIG, "fig_app_compare.png") });
const compareInsight = await page.$eval("#v2-sub", (e) => e.textContent.trim());

// Heaviest state: event layer on and four compared cantons; the map redraws its dots on every period change
await page.evaluate(`(() => { const d = document.getElementById("toggle-density"); d.checked = true; d.dispatchEvent(new Event("change")); })()`);
const periodHeavyMs = [];
for (let k = 0; k < 3; k++) {
  for (const label of ["2014–19", "2020–22", "2023–25", "All"]) {
    periodHeavyMs.push(await page.evaluate(`(async () => {
      const b = [...document.querySelectorAll("#presets button")].find((x) => x.textContent === ${JSON.stringify(label)});
      const t0 = performance.now(); b.click(); await ${nextFrames}; return performance.now() - t0;
    })()`));
  }
}
// Event layer on, no canton in focus: all dots of the period are drawn
await page.click("#compare-toggle");
await page.evaluate(`(() => { document.getElementById("clear-selection").click(); })()`);
const periodDotsMs = [];
for (let k = 0; k < 3; k++) {
  for (const label of ["2014–19", "2020–22", "2023–25", "All"]) {
    periodDotsMs.push(await page.evaluate(`(async () => {
      const b = [...document.querySelectorAll("#presets button")].find((x) => x.textContent === ${JSON.stringify(label)});
      const t0 = performance.now(); b.click(); await ${nextFrames}; return performance.now() - t0;
    })()`));
  }
}

const result = {
  browser: await browser.version(),
  viewport: "1600x900",
  load_ms_median: Math.round(median(loads)),
  select_ms_median: Math.round(median(selectMs)),
  select_ms_max: Math.round(Math.max(...selectMs)),
  period_change_ms_median: Math.round(median(periodMs)),
  period_change_ms_max: Math.round(Math.max(...periodMs)),
  compare_add_ms_median: Math.round(median(compareMs)),
  compare_add_ms_max: Math.round(Math.max(...compareMs)),
  period_change_event_layer_ms_median: Math.round(median(periodDotsMs)),
  period_change_event_layer_ms_max: Math.round(Math.max(...periodDotsMs)),
  period_change_event_layer_compare4_ms_median: Math.round(median(periodHeavyMs)),
  period_change_event_layer_compare4_ms_max: Math.round(Math.max(...periodHeavyMs)),
  data_kb: Math.round(fs.statSync(path.join(ROOT, "app", "data", "app_data.js")).size / 1024),
  compare_figure_cantons: COMPARED,
  compare_figure_insight: compareInsight,
  default_period_top3: top3,
  page_errors: errors,
};
fs.writeFileSync(path.join(ROOT, "data", "qa", "qa_performance.json"), JSON.stringify(result, null, 2));
console.log(result);
await browser.close();
