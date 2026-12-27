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

  const cdp = await ctx.newCDPSession(page);
  const shot = async (fname) => {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, fname), Buffer.from(data, 'base64'));
  };

  await page.goto('http://127.0.0.1:4179/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => Boolean(window.__GTA_DEBUG__ && window.__GTA_QA__), { timeout: 30000 });

  // Inspect all 4 cleaned GTA V opening slides (zero watermarks, zero double loading bars)
  for (let s = 0; s < 4; s++) {
    await page.evaluate((idx) => window.__GTA_QA__?.jumpToOpeningSlide(idx), s);
    await wait(550);
    await shot(`${name}_opening_slide${s + 1}.png`);
  }

  // Drop into Lal Chowk -> Ambassador -> Gulmarg Snowmobile -> KashPhone -> Dal Lake -> Credits
  await page.evaluate(() => window.__GTA_QA__?.dropIntoLalChowk());
  await wait(800);
  await shot(`${name}_lal_chowk.png`);

  await page.evaluate(() => window.__GTA_QA__?.spawnAmbassadorAndSumo());
  await wait(600);
  await shot(`${name}_ambassador.png`);

  await page.evaluate(() => window.__GTA_QA__?.spawnSmartBusAndSplendor());
  await wait(550);
  await shot(`${name}_splendor_bus.png`);

  await page.evaluate(() => window.__GTA_QA__?.spawnSnowmobileRidge());
  await wait(600);
  await shot(`${name}_gulmarg_snowmobile.png`);

  await page.evaluate(() => window.__GTA_QA__?.openWeaponWheel());
  await wait(350);
  await shot(`${name}_item_wheel.png`);
  await page.evaluate(() => window.__GTA_QA__?.closeWeaponWheel());

  await page.evaluate(() => window.__GTA_QA__?.openPhone());
  await wait(450);
  await shot(`${name}_kashgram_phone.png`);
  await page.evaluate(() => window.__GTA_QA__?.openPhone());

  await page.evaluate(() => window.__GTA_QA__?.viewDalLake());
  await wait(650);
  await shot(`${name}_dal_lake.png`);

  await page.evaluate(() => {
    window.__GTA_QA__?.dropIntoLalChowk();
    window.__GTA_QA__?.triggerWantedChase();
  });
  await wait(550);
  await shot(`${name}_wanted_reporter.png`);

  await page.evaluate(() => window.__GTA_QA__?.openWeaponWheel());
  await wait(400);
  await shot(`${name}_weapon_wheel.png`);
  await page.evaluate(() => window.__GTA_QA__?.closeWeaponWheel());

  await page.evaluate(() => window.__GTA_QA__?.triggerWantedChase());
  await wait(550);
  await shot(`${name}_wanted_chase.png`);

  await page.evaluate(() => window.__GTA_QA__?.testCharacterSwitch());
  await wait(350);
  await shot(`${name}_char_switch.png`);

  await page.evaluate(() => window.__GTA_QA__?.triggerFinaleCredits());
  await wait(550);
  await shot(`${name}_ending_credits.png`);

  const dbg = await page.evaluate(() => window.__GTA_DEBUG__);
  console.log(`[QA ${name}]`, JSON.stringify(dbg));
  await ctx.close();

  if (!dbg || dbg.hasNaN) throw new Error(`${name}: NaN telemetry`);
  if (dbg.pedsAnimated < 10 || dbg.vehiclesCount < 14) throw new Error(`${name}: Missing NPCs or 15-vehicle fleet`);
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
