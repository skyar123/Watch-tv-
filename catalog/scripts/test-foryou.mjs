/** The feed itself: on your services, for both of you, holding still, never stuck. Invented taste. */
import { chromium, devices } from 'playwright';
import { installLiveApiShim } from './live-shim.mjs';
import { encode } from '../src/lib/tasteLink.js';
const BASE = process.env.BASE || 'http://localhost:4173';
let bad = 0;
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 14 Pro'], serviceWorkers: 'block' });
const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
await installLiveApiShim(page);
// A trailer lookup that takes its time, to catch one being dropped on scroll.
await page.route('**/api/trailer**', async r => { await new Promise(d => setTimeout(d, 1500));
  r.fulfill({ status: 200, contentType: 'application/json', body: '{"key":"dQw4w9WgXcQ","source":"youtube-search","confidence":"high"}' }); });
await page.addInitScript(() => { window.__slow = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__slow.push([e.startTime, e.duration]))).observe({ type: 'longtask', buffered: true }); });
const code = encode({ l: [530, 526, 49], f: [80, 174], m: [169, 82, 161], w: [], s: ['Hulu', 'Netflix', 'Amazon Prime Video', 'Apple TV Plus'], n: {}, en: true, at: 1.7e12 });
await page.goto(`${BASE}/#taste=${code}`);
await page.getByText('Both of us').first().click();
const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('tonight:v2')));
check('it opens on both of you', (await store()).active === 'together');
await page.waitForFunction(() => [...document.querySelectorAll('button')].find(b => b.innerText === 'Both of ours')?.disabled === false);
await page.waitForTimeout(2500); await page.getByRole('button', { name: 'Both of ours' }).click();
await page.getByRole('button', { name: 'Feed', exact: true }).click();
await page.waitForSelector('.feed-card'); await page.waitForTimeout(2500);
check('a short list for the pair, not a catalogue', await page.getByText(/^1 of (\d{2}|1\d\d) for you both$/).count() === 1);
const here = () => page.evaluate(() => { const r = document.querySelector('.feed-scroll'), i = Math.round(r.scrollTop / r.clientHeight);
  const c = r.querySelector(`[data-idx="${i}"]`), n = r.querySelector(`[data-idx="${i + 1}"]`);
  return { i, name: c.querySelector('h2').innerText, where: c.querySelector('.feed-text p').innerText, next: n?.querySelector('h2').innerText }; });
const down = async () => { await page.evaluate(() => { const r = document.querySelector('.feed-scroll'); r.scrollTo({ top: r.scrollTop + r.clientHeight, behavior: 'instant' }); }); await page.waitForTimeout(350); };
check('the card says why, even once its details arrive', await page.locator('[data-idx="0"] .feed-text').getByText(/tend to love this|both like|leans/i).count() === 1);
const seen = [];
for (let k = 0; k < 8; k++) { seen.push(await here()); await down(); }
check('every card is on Netflix, Hulu, Prime or Apple', seen.every(s => /(Netflix|Hulu|Prime Video|Apple TV)/.test(s.where)), seen.map(s => s.name).join(', '));
check('no show twice', new Set(seen.map(s => s.name)).size === 8);
const landed = await here(); await page.waitForTimeout(2600);
check('scrolling fast does not lose the trailer', await page.locator('.trailer-frame iframe[src*="dQw4w9WgXcQ"]').count() === 1);
await page.evaluate(() => { window.__slow = []; });
await page.locator(`[data-idx="${landed.i}"] button[aria-label="Seen it"]`).click();
await page.locator(`[data-idx="${landed.i}"] button[aria-label="Meh"]`).click();
await page.waitForTimeout(400); const soon = await here(); await page.waitForTimeout(2500); const later = await here();
check('rating a card brings up the one underneath', soon.name === landed.next, `${landed.name}, then ${soon.name}`);
check('and re-ranking leaves it there', later.name === soon.name && later.i === landed.i);
const slow = await page.evaluate(() => Math.max(0, ...window.__slow.map(s => s[1])));
check('without freezing', slow < 350, `longest ${Math.round(slow)} ms`);
const s = await store(); check('what you rate together is kept as together', Object.keys(s.profiles.together.rated).length === 1);
check('the undo pill has gone by itself', await page.locator('[data-undo]').count() === 0);
// Straight on to the next one, which is what the old bar got in the way of.
await page.locator(`[data-idx="${later.i}"] button[aria-label="Seen it"]`).click();
await page.locator(`[data-idx="${later.i}"] button[aria-label="Fine"]`).click();
await page.locator('[data-undo]').click(); await page.waitForTimeout(500);
check('and a slip can be undone', Object.keys((await store()).profiles.together.rated).length === 1 && (await here()).name === later.name);

// Saving takes a show out of the feed and puts it on a shelf.
const mine = await here();
await page.locator(`[data-idx="${mine.i}"] button[aria-label="Save"]`).click();
await page.waitForTimeout(1300);
const then = await here();
check('a saved show leaves the feed', then.name !== mine.name, `${mine.name}, then ${then.name}`);
await page.locator('button[aria-label="Switch to the grid"]').click();
const tiles = page.locator('button[aria-label*="Open in the feed"]');
await tiles.first().waitFor();
check('the grid is the same short list', await page.getByText(/^\d{2,3} shows for you both$/).count() === 1);
check('and is light enough for a phone', await page.evaluate(() => document.querySelectorAll('*').length) < 3000,
  `${await page.evaluate(() => document.querySelectorAll('*').length)} elements`);
check('without the saved show', !(await tiles.evaluateAll(e => e.map(x => x.getAttribute('aria-label')))).some(x => x.startsWith(`${mine.name},`)));
const pickName = (await tiles.nth(4).getAttribute('aria-label')).replace(/(, \d{4})?\. Open.*$/, '');
await tiles.nth(4).click(); await page.waitForTimeout(700);
check('tapping a tile opens that show', (await here()).name === pickName, pickName);
await page.getByRole('button', { name: 'Mine', exact: true }).click();
const row = page.getByLabel('Saved', { exact: true });
await row.getByText(mine.name, { exact: true }).waitFor();
check('it is in Saved, on a shelf', await row.locator('h3').count() === 1, await row.locator('h3').innerText());

// Opening the app again.
await page.reload(); const t0 = Date.now();
await page.getByRole('button', { name: 'Feed', exact: true }).click();
await page.waitForSelector('.feed-card'); const quick = Date.now() - t0;
const opened = await here();
check('next time there is a card at once', quick < 1500, `${quick} ms`);
await page.getByText(/^1 of \d+ for you both$/).waitFor({ timeout: 20000 }); await page.waitForTimeout(500);
const settled = await here();
check('and it stays put when the rest arrives', settled.name === opened.name && settled.next === opened.next, opened.name);
check('no errors in the page', !errors.length, errors[0]);
await browser.close(); console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
