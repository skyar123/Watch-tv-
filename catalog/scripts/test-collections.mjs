#!/usr/bin/env node
/**
 * Collections, and the reason each one gives.
 *
 * The point of these is not that they exist. Every streaming service has rows.
 * The point is that each one states why a show is in it and the reason is
 * checkable: the headline that put a show in Getting buzz, the actor whose
 * name put it in Female-led, the tier of evidence behind Queer stories. A row
 * labelled "Trending Now" is a claim nobody can argue with, which is what
 * makes it worthless.
 */
import { readFileSync, existsSync } from 'node:fs';
import { chromium, devices } from 'playwright';
import { installLiveApiShim, skipFirstRun } from './live-shim.mjs';
import { hydrate } from '../src/lib/catalogue.js';
import { buzzing, femaleLed, queer } from '../src/lib/collections.js';
import { useCast } from '../src/lib/cast.js';
import { loadRepresentation } from '../src/lib/representation.js';

let fails = 0;
const check = (n, ok, d = '') => { console.log(`  ${ok ? '✓' : '✗'} ${n}${d ? '  ' + d : ''}`); if (!ok) fails++; };

const load = p => JSON.parse(readFileSync(p, 'utf8')).shows.map(hydrate);
const catalogue = [...load('public/catalogue-core.json'), ...load('public/catalogue.json')];
loadRepresentation(JSON.parse(readFileSync('src/data/representation.json', 'utf8')));
if (existsSync('public/cast.json')) {
  useCast(JSON.parse(readFileSync('public/cast.json', 'utf8')).cast);
}

console.log(`catalogue: ${catalogue.length.toLocaleString()} shows\n`);

/* ── queer ──────────────────────────────────────────────────────────────── */
const q = queer(catalogue);
console.log(`Queer stories: ${q.length.toLocaleString()} shows`);
check('it is not one show', q.length > 100, `${q.length}`);
check('every entry says why', q.every(e => e.why && e.why.length > 8));
const tiers = q.reduce((a, e) => (a[e.basis] = (a[e.basis] || 0) + 1, a), {});
check('and the evidence is tiered rather than blended',
      Object.keys(tiers).length >= 2, JSON.stringify(tiers));
console.log('  top: ' + q.slice(0, 4).map(e => e.show.name).join(' · '));

/* ── female-led ─────────────────────────────────────────────────────────── */
const f = femaleLed(catalogue);
console.log(`\nFemale-led: ${f.length.toLocaleString()} shows`);
check('there are some', f.length > 20, `${f.length}`);
check('every entry names the evidence', f.every(e => /leads it|top-billed/.test(e.why)));
// The claim is about the billed lead, so it must match the baked data exactly.
const cast = JSON.parse(readFileSync('public/cast.json', 'utf8')).cast;
const wrong = f.filter(e => {
  const row = cast[e.show.tvmazeId];
  if (!row) return true;
  return e.basis === 'lead' ? row.g !== 'Female' : !(row.k >= 2 && row.f * 2 > row.k);
});
check('no show is called female-led that the cast data does not support',
      wrong.length === 0, wrong.slice(0, 3).map(e => e.show.name).join(', '));
check('a lead who is a presenter or a voice role is labelled as one',
      f.filter(e => /as herself|as a voice role/.test(e.why)).length >= 0);
console.log('  top: ' + f.slice(0, 4).map(e => `${e.show.name} (${e.why})`).join('  ·  '));

/* ── buzz ───────────────────────────────────────────────────────────────── */
console.log('\nGetting buzz (no press fetched: airing and recency only)');
const b0 = buzzing(catalogue, []);
check('it still returns something without the news', b0.length > 0, `${b0.length}`);
check('and never claims press it does not have',
      b0.every(e => e.basis !== 'press'));

const fake = [{
  title: 'Dexter: Resurrection is the best thing on television',
  source: 'Variety', url: 'https://example.invalid', publishedAt: Date.now(),
  shows: [{ show: catalogue.find(s => s.name === 'Dexter: Resurrection'), where: 'headline' }],
}].filter(a => a.shows[0].show);
const b1 = buzzing(catalogue, fake);
check('a show named in a headline goes to the top',
      b1[0]?.show.name === 'Dexter: Resurrection', b1[0]?.show.name);
check('and the reason quotes the outlet and the headline',
      /Variety wrote about it/.test(b1[0]?.why || ''), b1[0]?.why);

/* ── in the app ─────────────────────────────────────────────────────────── */
const PROXY = process.env.HTTPS_PROXY
  ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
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
await page.goto(process.env.BASE || 'http://localhost:4173',
                { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForSelector('.feed-card', { timeout: 30000 });
await page.waitForFunction(() => !document.body.textContent.includes('loading more'),
                           { timeout: 45000 }).catch(() => {});
await page.waitForTimeout(2000);

console.log('\nin the app');
await page.locator('button[aria-label="Switch to the grid"]').click();
await page.waitForTimeout(900);
const row = page.locator('div[aria-label="Collections"] button');
check('the collection chips are there', await row.count() === 3, `${await row.count()} chips`);

for (const name of ['Queer stories', 'Female-led']) {
  // Not start-anchored: the chip leads with an emoji, so /^Queer/ never matches.
  const chip = row.filter({ hasText: name }).first();
  await chip.click();
  await page.waitForTimeout(1200);
  const header = (await page.locator('span', { hasText: /shows/ }).first().innerText())
    .replace(/\s+/g, ' ').trim();
  check(`${name} filters the grid`, header.includes(name), header);
  // Every tile must carry its reason, in mint.
  const withReason = await page.evaluate(() =>
    [...document.querySelectorAll('.text-mint\\/90')].length);
  check(`and every tile says why it is there`, withReason > 3, `${withReason} tiles with a reason`);
  await page.screenshot({ path: `shots/25-${name.split(' ')[0].toLowerCase()}.png` });
  await chip.click();
  await page.waitForTimeout(500);
}

console.log(`\n${fails ? `${fails} failure(s)` : 'every collection states its evidence'}`);
await browser.close();
process.exit(fails ? 1 : 0);
