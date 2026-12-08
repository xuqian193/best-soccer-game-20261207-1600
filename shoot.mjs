// Headless-Chrome screenshot driver for Striker's Cup.
// Reads shots.json, renders each ?shot= staging in the real game, and writes
// 1280x720 JPEGs to screenshots/ (each <= 256 KiB, quality stepped down until
// it fits). Uses the shared playwright-core at ~/workspace/makefun/tools/pwtest/
// and Chrome at /opt/meta-chromium/chrome over CDP on port 9335.
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const require = createRequire('/home/hatch/workspace/makefun/tools/pwtest/');
const { chromium } = require('playwright-core');

const ROOT = dirname(fileURLToPath(import.meta.url));
const GAME_DIR = join(ROOT, 'game');
const SHOTS_DIR = join(ROOT, 'screenshots');
const PROFILE_DIR = '/home/hatch/workspace/makefun/tools/chrome-profiles/soccer-20261207';
const WEBGL_FILE = '/var/lib/hatch-browser/rootfs-base/usr/share/hatch/chromium/webgl-allowed-domains.txt';
const WEBGL_SHA = createHash('sha256').update(readFileSync(WEBGL_FILE)).digest('hex');
const PORT = 9335;
const MAX_BYTES = 256 * 1024;

export async function launchBrowser() {
  const { spawn } = await import('node:child_process');
  const chrome = spawn('/opt/meta-chromium/chrome', [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    '--no-first-run', '--disable-extensions', '--allow-file-access-from-files',
    '--user-data-dir=' + PROFILE_DIR,
    '--hatch-webgl-allowed-domains-file=' + WEBGL_FILE,
    '--hatch-webgl-allowed-domains-sha256=' + WEBGL_SHA,
    '--remote-debugging-port=' + PORT,
    '--remote-debugging-address=127.0.0.1',
    'about:blank',
  ], { stdio: 'ignore' });
  const endpoint = 'http://127.0.0.1:' + PORT + '/json/version';
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(endpoint);
      if (res.ok) break;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  const browser = await chromium.connectOverCDP(endpoint);
  return { browser, chrome };
}

async function main() {
  const shots = JSON.parse(await readFile(join(ROOT, 'shots.json'), 'utf8'));
  await mkdir(SHOTS_DIR, { recursive: true });
  const { browser, chrome } = await launchBrowser();
  let failed = false;
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    for (const shot of shots) {
      const page = await context.newPage();
      const errors = [];
      page.on('console', (msg) => { if (msg.type() === 'error') errors.push('console: ' + msg.text()); });
      page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));
      const url = 'file://' + GAME_DIR + '/index.html' + shot.query;
      console.log('shooting ' + shot.name + ' <- ' + url);
      await page.goto(url, { waitUntil: 'load', timeout: 60000 });
      await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 120000 });
      await page.waitForTimeout(400);
      let quality = 88;
      let buf;
      do {
        buf = await page.screenshot({ type: 'jpeg', quality });
        if (buf.length <= MAX_BYTES || quality <= 50) break;
        quality -= 8;
      } while (true);
      const out = join(SHOTS_DIR, shot.name);
      await writeFile(out, buf);
      console.log('  wrote ' + out + ' (' + buf.length + ' bytes, quality ' + quality + ')');
      if (buf.length > MAX_BYTES) {
        failed = true;
        console.error('  STILL OVER 256 KiB at quality ' + quality);
      }
      if (errors.length > 0) {
        failed = true;
        console.error('  ERRORS on ' + shot.name + ':');
        for (const e of errors) console.error('   ' + e);
      }
      await page.close();
    }
    await context.close();
  } finally {
    await browser.close();
    chrome.kill();
  }
  if (failed) {
    console.error('shoot.mjs: problems found — failing');
    process.exit(1);
  }
  console.log('shoot.mjs: all shots done, run id ' + randomUUID().slice(0, 8));
}

import { pathToFileURL } from 'node:url';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
