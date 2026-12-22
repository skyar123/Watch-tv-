/** The Tonight tab, on a phone: ask, choose, answer, veto, undo, two people. */
import { chromium, devices } from 'playwright';
import { installLiveApiShim } from './live-shim.mjs';

const BASE = process.env.BASE || 'http://localhost:4173';
let bad = 0;
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 14 Pro'], serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await installLiveApiShim(page);
await page.addInitScript(() => {
  if (localStorage.getItem('tonight:v2')) return;
  const now = Date.now();
  const person = (name, ids) => ({ name, emoji: '🌙', services: ['Netflix', 'Hulu', 'Amazon Prime Video'],
    saved: Object.fromEntries(ids.map(i => [`tvmaze:${i}`, { addedAt: now, name: String(i), loved: true }])),
    watched: Object.fromEntries(ids.map(i => [`tvmaze:${i}`, { __all: now }])),
    notForMe: {}, seen: {}, providerLog: {}, moodLog: [], taste: { likes: {}, dislikes: {}, explicit: {} }, gone: {}, updatedAt: now });
  localStorage.setItem('tonight:v2', JSON.stringify({ version: 2, active: 'p1', pairFirst: true, introSeen: true,
    profiles: { p1: person('Skylar', [169, 179]), p2: person('Anja', [526, 171]) } }));
});
const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('tonight:v2')));
const sides = page.getByRole('button', { name: /^I would rather watch/ });
const names = () => sides.evaluateAll(e => e.map(x => x.getAttribute('aria-label').slice(21)));

await page.goto(BASE);
await page.getByRole('heading', { name: 'What are we watching?' }).waitFor();
check('opens on Tonight', await page.locator('nav button[aria-current]').innerText() === 'Tonight');
const go = page.getByRole('button', { name: 'Find my show' });
await go.waitFor({ timeout: 30000 });
await page.waitForTimeout(2500);
await page.getByRole('button', { name: 'Gripping' }).click();
await go.click();
await sides.first().waitFor();
const first = await names();
check('two different shows to choose between', first.length === 2 && first[0] !== first[1], first.join(' or '));
const nav = await page.locator('nav').boundingBox(), n = await page.getByRole('button', { name: 'Neither of these' }).boundingBox();
check('"Neither" is on screen without scrolling', n.y + n.height * 0.6 < nav.y, `${Math.round(n.y)} against ${Math.round(nav.y)}`);

await page.getByRole('button', { name: 'Neither of these' }).click();
const second = await names();
check('neither brings two new ones', !second.some(x => first.includes(x)), second.join(' or '));
await page.getByRole('button', { name: 'Go back' }).click();
check('back returns to the same question', (await names()).join() === first.join());

let taps = 0;
while (await sides.count() && taps < 12) { await sides.nth(taps % 2).click(); taps++; await page.waitForTimeout(120); }
check('an answer within seven taps', taps <= 7, `${taps}`);
await page.getByText('Tonight, watch').waitFor();
const title = () => page.locator('h1').first().innerText();
const one = await title();
check('it names one show', one.length > 0, one);
check('it says why', await page.getByText(/tend to love this|Tonight you leaned/).count() > 0);
await page.getByRole('button', { name: 'Not this one' }).click();
await page.getByRole('button', { name: 'Not feeling it' }).click();
await page.waitForFunction(o => document.querySelector('h1').innerText !== o, one);
check('turning it down gives another at once', await title() !== one, await title());
const want = await title();
await page.getByRole('button', { name: 'Watch this tonight' }).click();
await page.getByText('Decided. Enjoy it.').waitFor();
check('the decision is remembered', (await store()).profiles.p1.tonight?.name === want);

// Tomorrow.
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('tonight:v2'));
  s.profiles.p1.tonight.at -= 20 * 3600e3; localStorage.setItem('tonight:v2', JSON.stringify(s));
});
await page.reload();
await page.getByText(`How was ${want}?`).waitFor();
await page.getByRole('button', { name: 'Loved it' }).click();
const after = (await store()).profiles.p1;
check('loving it teaches the app', !after.tonight && Object.values(after.saved).some(x => x.name === want && x.loved));

// Two people.
await page.getByRole('button', { name: /Together/ }).first().click();
await go.waitFor();
await page.waitForTimeout(2500);
await go.click();
await sides.first().waitFor();
const asked = [];
for (let i = 0; i < 14 && await sides.count(); i++) {
  asked.push((await title()).split(',')[0]);
  await sides.first().click(); await page.waitForTimeout(120);
}
check('they take turns', asked.every((a, i) => i === 0 || a !== asked[i - 1]) && asked[0] !== asked[1], asked.join(' '));
check('the same number each', asked.length % 2 === 0);
check('one answer for both', await page.getByText('For Skylar and Anja, tonight').count() === 1, await title());
check('no errors in the page', errors.length === 0, errors.slice(0, 2).join(' | '));
await browser.close();
console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
