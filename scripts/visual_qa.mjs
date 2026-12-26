import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'qa_screenshots';
fs.mkdirSync(OUT, { recursive: true });
const wait = (ms) => new Promise(r => setTimeout(r, ms));

async function testViewport(browser, name, viewport, isMobile) {
  const ctx = await browser.newContext({ viewport, hasTouch: isMobile, isMobile });
  const page = await ctx.newPage();
  const errors = [];
  const failed = [];

  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });

  const shot = async (fname) => {
    await page.screenshot({ path: path.join(OUT, fname), animations: 'disabled', timeout: 45000 });
  };

  await page.goto('http://127.0.0.1:4179/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => Boolean(window.__GTA_DEBUG__), { timeout: 30000 });
  await wait(800);
  await shot(`${name}_01_title.png`);

  await page.click('#btn-new-story');
  await wait(900);
  await shot(`${name}_02_prologue_lal_chowk.png`);

  await page.evaluate(() => window.__GTA_QA__?.spawnSumoAtLalChowk());
  await wait(700);
  await shot(`${name}_03_tata_sumo.png`);

  await page.evaluate(() => window.__GTA_QA__?.openPhone());
  await wait(500);
  await shot(`${name}_04_kashgram_phone.png`);
  await page.evaluate(() => window.__GTA_QA__?.openPhone());

  await page.evaluate(() => window.__GTA_QA__?.viewDalLake());
  await wait(700);
  await shot(`${name}_05_dal_lake.png`);

  await page.evaluate(() => window.__GTA_QA__?.triggerFinaleCredits());
  await wait(600);
  await shot(`${name}_06_ending_credits.png`);

  const dbg = await page.evaluate(() => window.__GTA_DEBUG__);
  console.log(`[QA ${name}]`, JSON.stringify(dbg));
  await ctx.close();

  if (!dbg || dbg.hasNaN) throw new Error(`${name}: NaN telemetry`);
  if (dbg.pedsAnimated < 10 || dbg.vehiclesCount < 12) throw new Error(`${name}: Missing animated NPCs or 12-vehicle fleet`);
  if (errors.length) throw new Error(`${name} console errors: ${errors.join(' | ')}`);
  if (failed.length) throw new Error(`${name} 404s: ${failed.join(' | ')}`);
}

async function run() {
  const srv = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4179', '--strictPort'], { stdio: 'ignore' });
  await wait(2500);
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--no-sandbox'],
  });
  try {
    await testViewport(browser, 'desktop', { width: 1280, height: 720 }, false);
    await testViewport(browser, 'mobile_landscape', { width: 844, height: 390 }, true);
    console.log('[Dual-Viewport QA] ALL CHECKS PASSED!');
  } finally {
    await browser.close();
    srv.kill('SIGTERM');
  }
}

run().catch(err => { console.error('[QA FAILED]', err.message); process.exit(1); });
