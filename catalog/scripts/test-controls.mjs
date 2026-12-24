#!/usr/bin/env node
/**
 * The card controls, which are now buttons first and gestures second.
 *
 * A swipe is a lovely thing when it lands and a mystery when it does not, and
 * the report from using this on a real phone was that it did not. So every
 * action has a labelled control, and this checks that each one does what its
 * label says, that double-tap hearts in place rather than throwing the card
 * away, and that nothing in the rail is under 44pt or under the caption.
 */
import { chromium, devices } from 'playwright';
import { installLiveApiShim, skipFirstRun } from './live-shim.mjs';

const PROXY = process.env.HTTPS_PROXY
  ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const BASE = process.env.BASE || 'http://localhost:4173';
const LANDSCAPE = { width: 852, height: 393 };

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

const profile = () => page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('tonight:v2') || '{}');
  return s.profiles?.[s.active] || {};
});
const topCard = () => page.evaluate(() => {
  const r = document.querySelector('.feed-scroll');
  const i = Math.round(r.scrollTop / r.clientHeight);
  return r.querySelector(`[data-idx="${i}"] h2`)?.textContent ?? null;
});

await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForSelector('.feed-card', { timeout: 30000 });
await page.waitForFunction(() => !document.body.textContent.includes('loading more'),
                           { timeout: 45000 }).catch(() => {});
await page.waitForTimeout(1500);

console.log('every action has a control you can read');
for (const label of ['Info', 'Save', 'Seen it', 'Not for me']) {
  check(`"${label}" is on the card`,
        await page.locator(`.feed-card button[aria-label="${label}"]`).count() > 0);
}

console.log('and none of them is too small to hit');
const small = await page.evaluate(() => {
  const bad = [];
  for (const b of document.querySelectorAll('.feed-card button[aria-label]')) {
    const r = b.getBoundingClientRect();
    if (!r.width || r.top > window.innerHeight || r.bottom < 0) continue;
    if (r.height < 44 && r.width < 44) bad.push(`${b.getAttribute('aria-label')} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  return bad;
});
check('every visible control is at least 44pt', small.length === 0, small.join(' | '));

const hideBox = await page.locator('.feed-card button[aria-label="Not for me"]').first()
  .boundingBox();
check('Not for me is a big target', hideBox.width >= 56,
      `${Math.round(hideBox.width)}px wide`);

console.log('the rail does not sit on the words');
const overlap = await page.evaluate(() => {
  const rail = document.querySelector('.feed-card button[aria-label="Not for me"]').getBoundingClientRect();
  const h2 = document.querySelector('.feed-card h2').getBoundingClientRect();
  const sum = [...document.querySelectorAll('.feed-card p')]
    .map(p => p.getBoundingClientRect())
    .filter(r => r.width > 100 && r.height > 0);
  const hits = [h2, ...sum].filter(r =>
    r.right > rail.left && r.left < rail.right && r.bottom > rail.top && r.top < rail.bottom);
  return hits.length;
});
check('no caption text runs under the rail', overlap === 0, `${overlap} overlapping`);

console.log('double-tap hearts in place instead of throwing the card away');
const before = await topCard();
const box = await page.locator('.feed-card').first().boundingBox();
const x = box.x + box.width * 0.35, y = box.y + box.height * 0.4;
await page.mouse.click(x, y);
await page.mouse.click(x, y, { delay: 20 });
await page.waitForTimeout(500);
check('a heart burst appeared', await page.locator('.animate-burst').count() > 0);
const saved = (await profile()).saved || {};
check('it saved the show', Object.keys(saved).length === 1, Object.values(saved).map(s => s.name).join());
await page.waitForTimeout(900);
check('and then it leaves the feed, because it is on your list', (await topCard()) !== before,
      `${before} -> ${await topCard()}`);
check('no detail sheet opened behind it',
      await page.locator('[role="dialog"], .sheet').count() === 0);

console.log('"Seen it" and "Love it" record the strong signals');
/**
 * "Seen it" has to do two things that pull in opposite directions: never show
 * me this again, and do not count it against me. So the card LEAVES the feed
 * the moment you tap, which is why there is no "Watched" button to tap a second
 * time: the show it belonged to is gone. That is the point.
 */
const toRetire = await topCard();
await page.locator('.feed-card button[aria-label="Seen it"]').first().click();
check('it asks how it was, in three words', await page.locator('.feed-card button[aria-label="Meh"]').count() === 1);
await page.locator('.feed-card button[aria-label="No opinion"]').first().click();
await page.waitForTimeout(900);
check('Seen it marks the show watched', Object.keys((await profile()).watched || {}).length === 1);
check('and the show leaves the feed straight away', (await topCard()) !== toRetire,
      `${toRetire} -> ${await topCard()}`);
check('without being recorded as a dislike',
      Object.keys((await profile()).notForMe || {}).length === 0);

const toLove = await topCard();
await page.locator('.feed-card button[aria-label="Seen it"]').first().click();
await page.locator('.feed-card button[aria-label="Loved"]').first().click();
await page.waitForTimeout(900);
const p2 = await profile();
check('Love it records loved AND watched',
      Object.values(p2.saved || {}).some(s => s.loved) && Object.keys(p2.watched || {}).length === 2);
check('and it leaves the feed too', (await topCard()) !== toLove);
check('still nothing counted against you',
      Object.keys(p2.notForMe || {}).length === 0);

console.log('the big button skips immediately');
const toSkip = await topCard();
await page.locator('.feed-card button[aria-label="Not for me"]').first().click();
await page.waitForTimeout(900);
check('the show is hidden', Object.keys((await profile()).notForMe || {}).length === 1);
check('and the feed moved on', (await topCard()) !== toSkip, `${toSkip} -> ${await topCard()}`);

await page.screenshot({ path: 'shots/21-card-controls.png' });

console.log('landscape');
await page.setViewportSize(LANDSCAPE);
await page.waitForTimeout(1200);
const land = await page.evaluate(() => {
  // Only the card you are actually looking at. The window renders the three
  // cards either side of it and those are off-screen by design; counting them
  // reports a layout failure that is really the feed working.
  const root = document.querySelector('.feed-scroll');
  const i = Math.round(root.scrollTop / root.clientHeight);
  const card = root.querySelector(`[data-idx="${i}"] .feed-card`) || document.querySelector('.feed-card');
  const box = card.getBoundingClientRect();
  const bad = [];
  for (const b of card.querySelectorAll('button[aria-label]')) {
    const r = b.getBoundingClientRect();
    if (!r.width) continue;
    if (r.bottom > window.innerHeight + 1 || r.top < -1) bad.push(b.getAttribute('aria-label'));
  }
  // Under the bottom navigation is just as unreachable as off the screen.
  const nav = document.querySelector('nav')?.getBoundingClientRect();
  const buried = [];
  if (nav) {
    for (const b of card.querySelectorAll('button[aria-label]')) {
      const r = b.getBoundingClientRect();
      if (!r.width) continue;
      // The full-bleed "open details" layer covers the whole card on purpose;
      // it is a tap surface, not a control that has to clear the nav.
      if (r.width >= box.width - 2 && r.height >= box.height - 2) continue;
      if (r.bottom > nav.top + 1 && r.top < nav.bottom) buried.push(b.getAttribute('aria-label'));
    }
  }
  const rail = card.querySelector('.feed-rail');
  return { cardH: Math.round(box.height), viewH: window.innerHeight,
           offscreen: bad, buried,
           railRow: rail ? getComputedStyle(rail).flexDirection : '(no rail)',
           overflow: document.documentElement.scrollWidth - window.innerWidth };
});
check('the card still fills one screen', Math.abs(land.cardH - land.viewH) <= 2,
      `card ${land.cardH}px, viewport ${land.viewH}px`);
check('no control is pushed off the screen', land.offscreen.length === 0, land.offscreen.join(', '));
check('no horizontal overflow in landscape', land.overflow <= 0, `${land.overflow}px`);
check('and nothing is buried under the bottom nav', land.buried.length === 0, land.buried.join(', '));
await page.screenshot({ path: 'shots/22-landscape.png' });

console.log(`\n${fails ? `${fails} failure(s)` : 'the controls do what they say, in both orientations'}`);
await browser.close();
process.exit(fails ? 1 : 0);
