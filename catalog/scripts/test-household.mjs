#!/usr/bin/env node
/**
 * Two phones, one link.
 *
 * This is the thing the app is FOR and the thing it quietly did not do. Both
 * phones opened as Skylar with no household and nothing anywhere mentioned a
 * second person or a code, so two people could use it for a week, each training
 * the same profile, and Together would stay empty the whole time.
 *
 * And when they did get set up, the shared list lost data: the sync took the
 * whole profile with the newer timestamp, so if both added something to
 * Together the older addition vanished silently.
 */
import { chromium, devices } from 'playwright';
import { installLiveApiShim } from './live-shim.mjs';
import { mergeProfile } from '../src/lib/store.js';

const PROXY = process.env.HTTPS_PROXY
  ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const BASE = process.env.BASE || 'http://localhost:4173';

let fails = 0;
const check = (n, ok, d = '') => { console.log(`  ${ok ? '✓' : '✗'} ${n}${d ? '  ' + d : ''}`); if (!ok) fails++; };

/* ── the merge, which is where the data was being lost ──────────────────── */
console.log('the shared list must not lose what either of you added');
{
  const base = { saved: {}, watched: {}, notForMe: {}, seen: {}, gone: {}, updatedAt: 0 };
  const t = Date.now();
  const skylar = { ...base, saved: { A: { addedAt: t, name: 'The Bear' } }, updatedAt: t };
  const anja = { ...base, saved: { B: { addedAt: t + 100, name: 'Heartstopper' } }, updatedAt: t + 100 };
  const both = mergeProfile(skylar, anja);
  check('both additions survive a sync', Object.keys(both.saved).length === 2,
        Object.keys(both.saved).join());

  // A removal has to stick, or every unsave comes back from the other phone.
  const removed = { ...base, saved: {}, gone: { A: t + 200 }, updatedAt: t + 200 };
  check('a deliberate removal is not resurrected',
        Object.keys(mergeProfile(removed, skylar).saved).length === 0);
  // But re-adding it afterwards has to win.
  const readd = { ...base, saved: { A: { addedAt: t + 500, name: 'The Bear' } }, updatedAt: t + 500 };
  check('and re-adding it later still works', Boolean(mergeProfile(removed, readd).saved.A));

  // Episode progress from two phones is a union, not a choice.
  const w1 = { ...base, watched: { S: { e1: t, e2: t } }, updatedAt: t };
  const w2 = { ...base, watched: { S: { e3: t + 50 } }, updatedAt: t + 50 };
  check('episode progress from both phones adds up',
        Object.keys(mergeProfile(w1, w2).watched.S).length === 3);

  check('a merge that changes nothing reports nothing',
        mergeProfile(skylar, { ...base }) === skylar);
}

/* ── and the setup, which nobody was going to find ──────────────────────── */
const browser = await chromium.launch({ args: ['--no-sandbox'], proxy: PROXY });
const open = async (url) => {
  const ctx = await browser.newContext({
    ...devices['iPhone 13 Pro'], viewport: { width: 393, height: 852 },
    deviceScaleFactor: Number(process.env.SHOT_DPR || 1),
    hasTouch: true, isMobile: true, serviceWorkers: 'block',
    ...(PROXY ? { ignoreHTTPSErrors: true } : {}),
  });
  const p = await ctx.newPage();
  await installLiveApiShim(p);
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await p.waitForTimeout(1200);
  return p;
};
const raw = p => p.evaluate(() => JSON.parse(localStorage.getItem('tonight:v2') || '{}'));

console.log('\nthe first phone is asked who is holding it');
const A = await open(BASE);
check('it asks before showing a feed',
      await A.locator('text=Who has this phone?').count() === 1);
const names = await A.locator('button').filter({ hasText: /Skylar|Anja/ }).count();
check('and offers both people', names >= 2, `${names} choices`);
await A.screenshot({ path: 'shots/26-first-run.png' });

await A.locator('button').filter({ hasText: 'Skylar' }).first().click();
await A.getByRole('heading', { name: 'What are we watching?' }).waitFor({ timeout: 30000 });
const a1 = await raw(A);
check('choosing is remembered', a1.active === 'p1' && a1.introSeen === true);
check('and a household exists without anyone creating one', Boolean(a1.household), a1.household);

console.log('\nthe link carries the household to the second phone');
const B = await open(`${BASE}/?h=${a1.household}`);
const b1 = await raw(B);
check('the second phone joined on open', b1.household === a1.household, b1.household);
check('it was told so', await B.locator('text=/joined household/').count() === 1);
check('and it still asks who THIS phone is',
      await B.locator('text=Who has this phone?').count() === 1);

await B.locator('button').filter({ hasText: 'Anja' }).first().click();
await B.getByRole('heading', { name: 'What are we watching?' }).waitFor({ timeout: 30000 });
const b2 = await raw(B);
check('the second phone is the other person', b2.active === 'p2');
check('and the two phones are in the same household', b2.household === a1.household);

console.log('\nthe code is not left in the address bar');
check('the link is cleaned up after joining',
      !(await B.url()).includes('h='), await B.url());

console.log('\nasked once, not every time');
await B.reload({ waitUntil: 'domcontentloaded' });
await B.waitForTimeout(2000);
check('a reload goes straight to the app',
      await B.locator('text=Who has this phone?').count() === 0);

console.log(`\n${fails ? `${fails} failure(s)` : 'one link, two people, nothing lost between them'}`);
await browser.close();
process.exit(fails ? 1 : 0);
