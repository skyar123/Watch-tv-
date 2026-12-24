#!/usr/bin/env node
/**
 * News, run like the Goss. The rules are checked first on invented rows, then
 * the screen against the live sources, then against a fixed set of stories so
 * what it learns can be asserted exactly.
 */
import { chromium, devices } from 'playwright';
import { classify, isTV, tagStories, foldStories, rankForYou, voiceOf, evidence, offAir, spoils } from '../src/lib/goss.js';
import { postToBurst, episodes, sized } from '../netlify/functions/goss.js';
import { installLiveApiShim, skipFirstRun } from './live-shim.mjs';

const PROXY = process.env.HTTPS_PROXY
  ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const BASE = process.env.BASE || 'http://localhost:4173';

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

let fails = 0;
const check = (n, ok, d = '') => { console.log(`  ${ok ? '✓' : '✗'} ${n}${d ? '  ' + d : ''}`); if (!ok) fails++; };


const H = 3600e3, now = Date.now();

console.log('what sort of thing is it');
for (const [text, tv, want] of [
  ["Netflix cancels 'Harbor Lights' after one season", true, 'beef'],
  ['Harbor Lights | Official Trailer', true, 'trailer'],
  ['Harbor Lights Season 2, Episode 4 recap: high tide', true, 'review'],
  ['The cast of Harbor Lights went bowling', true, 'buzz'],
  ['Judge lets lawsuit over school policy proceed', false, 'buzz'],
]) check(`${want}: ${text}`, classify(text, tv) === want, classify(text, tv));
check('a courthouse story is not television', !isTV('Federal judge lets lawsuit over school policies proceed'));
check('a season finale is', isTV('That season finale broke me'));

console.log('one event, several outlets');
{
  const filler = Array.from({ length: 40 }, (_, i) => ({ source: `F${i}`, link: `f${i}`, at: now, title: `Filler${i} word${i} thing${i}x` }));
  const p = (source, title, h = 1) => ({ source, title, link: source + title, at: now - h * H });
  const rows = tagStories([p('A', "'Harbor Lights' Boss Promises Same Stormy Lighthouse"), p('B', 'Stormy lighthouse again, Harbor Lights creator says'),
    p('C', "'Quiet Orchard' casts Bea Example"), p('D', "'Quiet Orchard' adds a dog"), ...filler]);
  check('two reports of one event become one card', rows[0].story && rows[0].story === rows[1].story, String(evidence(rows[0].title)));
  check('two stories about one show stay two', !rows[2].story && !rows[3].story);
  const cards = foldStories(rows);
  check('folding loses nothing', cards.reduce((n, c) => n + 1 + c.also.length, 0) === rows.length);
}

console.log('the order');
{
  const b = (source, n, x = {}) => ({ channel: 'press', source, kind: 'buzz', link: `${source}${n}`, title: `${source} ${n}`, at: now - n * H, tv: true, ...x });
  const wall = [...Array(6)].map((_, i) => b('Loud', i + 1)), other = b('Small', 30);
  const plain = rankForYou([...wall, other]);
  check('no voice takes more than two before others get a turn', plain.findIndex(r => r.source === 'Small') === 2);
  const loved = rankForYou([...wall, other], { interestIn: r => (r.source === 'Small' ? { is: 'saved', name: 'Harbor Lights' } : null) });
  check('news of a show on your list comes first and says so', loved[0].source === 'Small' && loved[0].reason === 'Harbor Lights is on your list', loved[0].reason);
  check('a voice turned down is gone from For you', !rankForYou([...wall, other], { muted: new Set([voiceOf(other)]) }).some(r => r.source === 'Small'));
}

{
  const k = (kind, n) => ({ channel: 'press', source: `S${kind}${n}`, kind, link: kind + n, title: `${kind} ${n}`, at: now - (kind === 'buzz' ? n : 90 + n) * H, tv: true });
  const got = rankForYou([...Array(8)].map((_, i) => k('buzz', i)).concat([0, 1, 2].map(i => k('trailer', i)))).map(r => r.kind);
  check('never three of a kind running while there is something else', got.slice(0, 9).every((x, i, a) => i < 2 || x !== a[i - 1] || x !== a[i - 2]), got.join(' '));
  check('sport on television is not television', offAir('Charter sues the Lakers over TV rights'));
  check('a story that gives the plot away is known', spoils({ title: "'Harbor Lights' Finale Ending Explained" }) && !spoils({ title: 'Harbor Lights renewed' }));
}

console.log('posts and podcasts');
{
  const post = (text, x = {}) => ({ post: { uri: 'at://a/b/xyz', likeCount: 50, repostCount: 5, embed: null,
    author: { handle: 'critic.test', displayName: 'A Critic' }, record: { text, createdAt: new Date(now).toISOString(), langs: ['en'], ...x } } });
  const v = { note: 'TV critic' };
  const good = postToBurst(post('The new season of Harbor Lights is the best thing on television right now'), v, 0);
  check('a post about TV is kept, with who said it', good?.authorName === 'A Critic' && good.heat === 65 && good.link.endsWith('/critic.test/post/xyz'));
  check('a post about a dog is not', !postToBurst(post('My dog has learned to open the fridge and I am very proud'), v, 0));
  check('nor half of a conversation', !postToBurst(post('Yes, that season finale is exactly what I meant', { reply: {} }), v, 0));
  const xml = `<rss><item><title>Finale talk</title><pubDate>${new Date(now).toUTCString()}</pubDate><description>Hi</description><enclosure url="https://p.test/a.mp3"/></item><item><title>Cut o`;
  const eps = episodes(xml, { name: 'P' }, 0);
  check('a feed cut off halfway still gives whole episodes', eps.length === 1 && eps[0].link === 'https://p.test/a.mp3');
  check('pictures are asked for at phone size', sized('http://x.test/a-150x150.jpg?w=100') === 'https://x.test/a.jpg?w=800&width=800', sized('http://x.test/a-150x150.jpg?w=100'));
  check('and a script address is never a picture', sized('javascript:alert(1)') === null);
}

const story = (i, x = {}) => ({ kind: 'buzz', channel: 'press', source: `Outlet ${i}`, tone: 'tv', tv: true, title: `Invented headline number ${i}`,
  summary: 'A summary.', link: `https://example.invalid/${i}`, image: null, at: now - i * H, heat: 0, ...x });
const fixed = [
  story(1, { kind: 'beef' }),
  story(2, { source: 'Outlet 1' }),
  story(3, { story: 'S', coverage: 2 }), story(4, { story: 'S', coverage: 2 }),
  story(5, { tone: 'queer', tv: false, title: 'A court case with no television in it' }),
  story(6, { kind: 'trailer', channel: 'youtube', source: 'Channel', link: 'https://www.youtube.com/watch?v=AAAAAAAAAAA', title: 'Trailer one' }),
  story(7, { kind: 'trailer', channel: 'youtube', source: 'Channel', link: 'https://www.youtube.com/watch?v=BBBBBBBBBBB', title: 'Trailer two' }),
  story(20, { title: 'Heartstopper Forever Is the Ending We Deserved' }),
  ...Array.from({ length: 30 }, (_, i) => story(30 + i)),
];
const openNews = async () => {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('.feed-card', { timeout: 30000 });
  await page.waitForFunction(() => !document.body.textContent.includes('loading more'), { timeout: 40000 }).catch(() => {});
  await page.locator('nav button', { hasText: 'News' }).click();
  await page.waitForSelector('[data-goss]', { timeout: 40000 });
  await page.waitForTimeout(700);
};
const chip = t => page.locator('button[aria-pressed]', { hasText: t }).first();
const first = () => page.locator('[data-goss] a').first().innerText();

console.log('the live feed');
await openNews();
const kinds = await page.$$eval('[data-goss]', els => new Set(els.map(e => e.dataset.goss)).size);
check('a mix of kinds on the first page', kinds >= 3, `${kinds} kinds`);
check('some stories carry the show they are about', await page.locator('button[aria-label*="is named in the"]').count() > 0);
check('sources are listed', await page.locator('p', { hasText: 'Sources:' }).count() === 1);
await page.screenshot({ path: 'shots/09-news.png' });
await chip('Your shows').click();
check('with nothing saved, Your shows says what to do', await page.locator('p', { hasText: 'Nothing to match against yet' }).count() === 1);
await chip('Everything').click();
await page.waitForTimeout(300);
const url = page.url();
await page.locator('button[aria-label*="is named in the"]').first().click();
await page.waitForTimeout(900);
check('tapping the show opens it, not the article', page.url() === url && await page.locator('[role="dialog"], .sheet').count() >= 1);

console.log('a fixed feed, with one show on the list');
{
  const hs = await (await fetch('https://api.tvmaze.com/singlesearch/shows?q=Heartstopper')).json();
  await page.evaluate(([k, name]) => {
    const raw = JSON.parse(localStorage.getItem('tonight:v2'));
    raw.profiles[raw.active].saved = { [k]: { addedAt: Date.now(), name } };
    localStorage.setItem('tonight:v2', JSON.stringify(raw));
    localStorage.removeItem('tonight:goss');
  }, [`tvmaze:${hs.id}`, hs.name]);
}
let asked = 0;
await page.route('**/api/goss**', r => { asked++; return r.fulfill({ status: 200, contentType: 'application/json',
  body: JSON.stringify({ fetchedAt: now, bursts: fixed, sources: [{ name: 'Them', ok: false, reason: 'HTTP 403' }, { name: 'Variety', ok: true }] }) }); });
await page.route('**/www.youtube-nocookie.com/**', r => r.fulfill({ contentType: 'text/html', body: 'player' }));
await openNews();
check('the show on your list leads, from twenty hours ago', (await first()).startsWith('Heartstopper'), await first());
check('and the card says why', await page.locator('text=Heartstopper is on your list').count() >= 1);
check('a dead source is named', await page.locator('p', { hasText: 'Not answering right now: Them' }).count() === 1);
check('no court cases in Everything', await page.locator('text=A court case').count() === 0);
check('two outlets, one card', await page.locator('text=2 outlets').count() === 1);
await page.locator('button', { hasText: 'Also on this' }).click();
check('and the other one is a tap away', await page.locator('[data-goss] ul a').count() === 1);
await chip('Queer press').click();
check('their own shelf still has all of it', await page.locator('text=A court case').count() === 1);
await chip('Your shows').click();
check('Your shows holds only that', await page.locator('[data-goss]').count() === 1 && /1$/.test((await chip('Your shows').innerText()).trim()));

console.log('trailers play in place, one at a time');
await chip('Trailers').click();
await page.locator('button[aria-label^="Play "]').first().click();
await page.waitForTimeout(200);
await page.locator('button[aria-label^="Play "]').first().click();
await page.waitForTimeout(200);
check('starting the second stopped the first', await page.locator('[data-goss] iframe').count() === 1);

console.log('correcting it');
await chip('Everything').click();
const links = () => page.$$eval('[data-goss] > div a:first-of-type', els => els.map(e => e.href));
const before = await links();
const target = page.locator('[data-goss]', { hasText: 'Invented headline number 1' }).first();
await target.locator('button', { hasText: 'Less' }).scrollIntoViewIfNeeded();
await page.waitForTimeout(200);
const box = await target.boundingBox();
await target.locator('button', { hasText: 'Less' }).click();
await page.waitForTimeout(300);
const note = page.locator('li', { hasText: 'is out of For you' });
check('the card says so where it stood', Math.abs((await note.boundingBox()).y - box.y) < 4);
check('the rest of that voice went with it', await page.locator('[data-goss]', { hasText: 'Outlet 1 ' }).count() === 0
  && !(await links()).includes('https://example.invalid/2'));
await note.locator('button').click();
await page.waitForTimeout(300);
check('Put back puts everything back in order', JSON.stringify(await links()) === JSON.stringify(before));
await page.locator('[data-goss] button[aria-label^="Save this story"]').first().click();
check('saving a story does not move the page', JSON.stringify(await links()) === JSON.stringify(before));
await chip('Saved').click();
check('and it is on the Saved shelf', await page.locator('[data-goss]').count() === 1);
await chip('Everything').click();
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await page.waitForTimeout(700);
check('the rest loads as you scroll', await page.locator('[data-goss]').count() > 24, `${await page.locator('[data-goss]').count()} cards`);
check('all of that asked the server once', asked === 1, `${asked}`);
check('nothing runs off the side', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

console.log(`\n${fails ? `${fails} failure(s)` : 'the news reads like the goss'}`);
await browser.close();
process.exit(fails ? 1 : 0);
