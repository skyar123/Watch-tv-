#!/usr/bin/env node
/**
 * Following a person, and getting to a trailer.
 *
 * Two things a catalogue can do that a streaming service will not: tell you
 * everything one person made regardless of who is streaming it, and send you
 * straight to the trailer.
 */
import { chromium, devices } from 'playwright';
import { installLiveApiShim, skipFirstRun } from './live-shim.mjs';

const PROXY = process.env.HTTPS_PROXY
  ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const BASE = process.env.BASE || 'http://localhost:4173';

let fails = 0;
const check = (n, ok, d = '') => { console.log(`  ${ok ? '✓' : '✗'} ${n}${d ? '  ' + d : ''}`); if (!ok) fails++; };

const browser = await chromium.launch({ args: ['--no-sandbox'], proxy: PROXY });
const ctx = await browser.newContext({
  ...devices['iPhone 13 Pro'], viewport: { width: 393, height: 852 },
  deviceScaleFactor: Number(process.env.SHOT_DPR || 1),
  hasTouch: true, isMobile: true, serviceWorkers: 'block',
  ...(PROXY ? { ignoreHTTPSErrors: true } : {}),
});
const page = await ctx.newPage();
await installLiveApiShim(page);
// The app asks who is holding the phone before it shows anything; this
// test is not about that question. See scripts/live-shim.mjs.
await skipFirstRun(page);
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForSelector('.feed-card', { timeout: 30000 });
await page.waitForFunction(() => !document.body.textContent.includes('loading more'),
                           { timeout: 45000 }).catch(() => {});
await page.waitForTimeout(1500);

console.log('open the detail sheet');
await page.locator('.feed-card button[aria-label="Info"]').first().click();
await page.waitForTimeout(1600);
check('the sheet opened', await page.locator('[role="dialog"], .sheet').count() > 0);

console.log('the trailer is one obvious tap away');
// It plays in the sheet when one was found, and is a labelled search when not.
const player = page.getByRole('button', { name: /^Play the trailer/ });
const search = page.getByRole('link', { name: /Find the trailer on YouTube/ });
await player.or(search).first().waitFor({ timeout: 20000 });
const trailer = await player.count() ? player : search;
const tbox = await trailer.boundingBox();
check('it is a real button, not a footnote', tbox.height >= 44 && tbox.width > 200,
      `${Math.round(tbox.width)}x${Math.round(tbox.height)}`);
if (await player.count()) {
  await player.click();
  const src = await page.locator('[role="dialog"] iframe[src*="youtube-nocookie.com/embed/"]').getAttribute('src');
  check('and it plays here rather than leaving the app', /embed\/[\w-]{11}\?/.test(src), src.split('?')[0]);
} else {
  check('and says it is a search', /results\?search_query=/.test(await search.getAttribute('href')));
}

console.log('who made it');
await page.locator('button', { hasText: /^People$/ }).first().click();
await page.waitForTimeout(2500);
const chips = page.locator('button[aria-label*="See everything they made"]');
const n = await chips.count();
check('cast and crew are listed', n > 0, `${n} people`);
const first = await chips.first().getAttribute('aria-label');
console.log(`   first: ${first.replace('. See everything they made.', '')}`);
await page.screenshot({ path: 'shots/23-people.png' });

console.log('follow one of them');
await chips.first().click();
await page.waitForTimeout(2500);
const credits = await page.locator('button', { hasText: /★|Was in|Created|Wrote for|Executive/ }).count();
check('their other work is listed', credits > 0, `${credits} credits`);
const back = await page.locator('button', { hasText: 'Back to the cast' }).count();
check('and there is a way back', back === 1);
await page.screenshot({ path: 'shots/24-person.png' });

console.log('tapping one of their shows opens it');
// The second row, so the sheet has to actually move rather than reopening the
// show it was already on.
const rows = page.locator('button').filter({ hasText: /Created ·|Developed ·|Was in ·|Wrote for ·|Executive produced ·|Directed ·/ });
const rowCount = await rows.count();
let crashed = false;
page.on('pageerror', e => { crashed = e.message; });
if (rowCount > 1) {
  const want = (await rows.nth(1).innerText()).split('\n')[0].trim();
  await rows.nth(1).click();
  await page.waitForTimeout(2600);
  const title = await page.evaluate(() => {
    const sheet = document.querySelector('[role="dialog"], .sheet') || document.body;
    return sheet.querySelector('h2')?.textContent?.trim() || '';
  });
  check('the sheet moved to that show', title === want, `wanted "${want}", got "${title}"`);
  // A credit is a complete show record, not a hand-assembled stub. It was a
  // stub once and the sheet crashed on show.status.key, which is the kind of
  // thing that only shows up when you actually click the thing.
  check('and nothing threw on the way', crashed === false, String(crashed));
} else {
  check('the sheet moved to that show', false, `only ${rowCount} credit rows`);
}

console.log(`\n${fails ? `${fails} failure(s)` : 'you can follow a person, and you can get to the trailer'}`);
await browser.close();
process.exit(fails ? 1 : 0);
