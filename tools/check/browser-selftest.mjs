// Deliberately failing browser fixture for tools/check/browser-selftest.sh.
// It saves a real screenshot first, then fails an assertion, so the runner
// must report exit 1 and keep the diagnostics.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const base = new URL(process.argv[2] || 'http://127.0.0.1:18780/log/');
const browser = await puppeteer.launch({ executablePath: process.env.CLIFFWING_CHROMIUM || '/usr/bin/chromium', args: ['--disable-audio-output'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  await page.goto(base.href, { waitUntil: 'load' });
  const title = await page.title();
  if (process.env.SELFTEST_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.SELFTEST_SCREENSHOT_DIR}/selftest.png` });
  console.log(`SELFTEST loaded ${base.href}: ${title}`);
  assert.equal(title, 'SELFTEST expected title that no page has', 'SELFTEST deliberate browser assertion');
} finally {
  await browser.close();
}
