#!/usr/bin/env node
/**
 * Verify the feed actually gets a trailer for each card, and that exactly one
 * player exists at a time.
 *
 * The YouTube IFrame API is stubbed here. That is deliberate and it is a limit
 * worth stating: this sandbox cannot reach YouTube from the browser, so real
 * playback is NOT verified by this file. What is verified is our side of the
 * contract — that a key is resolved for every card, that a player is
 * constructed for the centred card with the params iOS requires, that leaving
 * a card destroys its player, and that muting is driven from one place.
 */
import { chromium, devices } from 'playwright';
import { installLiveApiShim, skipFirstRun } from './live-shim.mjs';

const PROXY = process.env.HTTPS_PROXY
  ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const BASE = process.env.BASE || 'http://localhost:4173';

const browser = await chromium.launch({ args: ['--no-sandbox'], proxy: PROXY });
const ctx = await browser.newContext({
  ...devices['iPhone 13 Pro'], viewport: { width: 393, height: 852 },
  hasTouch: true, isMobile: true, serviceWorkers: 'block',
  ...(PROXY ? { ignoreHTTPSErrors: true } : {}),
});
const page = await ctx.newPage();
await installLiveApiShim(page);
// The app asks who is holding the phone before it shows anything; this
// test is not about that question. See scripts/live-shim.mjs.
await skipFirstRun(page);

// Stand in for the YouTube IFrame API, recording what the app asks it to do.
await page.addInitScript(() => {
  window.__players = [];
  const State = { PLAYING: 1, ENDED: 0, PAUSED: 2 };
  class FakePlayer {
    constructor(host, opts) {
      this.opts = opts; this.destroyed = false; this.muted = true; this.playing = false;
      this.id = Math.random().toString(36).slice(2, 8);
      window.__players.push(this);
      // The real API replaces the host node with an iframe.
      const f = document.createElement('iframe');
      this.opts = opts;
      f.setAttribute('data-fake-yt', opts.videoId);
      f.src = `https://www.youtube-nocookie.com/embed/${opts.videoId}`;
      host.replaceWith(f);
      setTimeout(() => {
        if (this.destroyed) return;
        if (window.__refuseVideos > 0) { window.__refuseVideos--; opts.events?.onError?.({ data: 150, target: this }); return; }
        opts.events?.onReady?.({ target: this });
        if (window.__refuseAutoplay) return;      // iOS said no; nothing happens
        this.playing = true;
        opts.events?.onStateChange?.({ data: State.PLAYING, target: this });
      }, 30);
    }
    mute() { this.muted = true; }
    /**
     * The stub honours unMute unless the page asked it not to, which is how a
     * browser refusing to unmute outside a user gesture is simulated. That
     * refusal is the real iOS behaviour and it is what made the speaker icon
     * lie about the sound being on.
     */
    unMute() {
      if (window.__refuseUnmute) return;
      this.muted = false;
      // What an iPhone really does: sound without a tap stops the video.
      if (window.__pauseOnSound && !window.__tapping) {
        window.__pauses = (window.__pauses || 0) + 1;
        setTimeout(() => this.stop(), 20);
      }
    }
    stop() { this.playing = false; this.opts.events?.onStateChange?.({ data: State.PAUSED, target: this }); }
    getPlayerState() { return this.playing ? State.PLAYING : State.PAUSED; }
    isMuted() { return this.muted; }
    setVolume() {}
    /**
     * Refuses to start when the page asks it to, which is what iOS does in Low
     * Power Mode, Low Data Mode, and with Auto-Play Video Previews turned off.
     * There is no event and no flag for any of those: the embed simply sits
     * there. A gesture is always honoured, so `byGesture` models that.
     */
    playVideo(byGesture) {
      if (window.__refuseAutoplay && !byGesture) return;
      this.playing = true;
      this.opts?.events?.onStateChange?.({ data: State.PLAYING, target: this });
    }
    getVideoData() { return { video_id: this.opts.videoId }; }
    pauseVideo() { if (this.playing) this.stop(); }
    seekTo() {}
    /** The next card's video, in the same player. */
    loadVideoById(id) {
      this.playing = false; this.opts = { ...this.opts, videoId: id };
      setTimeout(() => {
        if (this.destroyed || this.opts.videoId !== id) return;
        if (window.__refuseVideos > 0) { window.__refuseVideos--; this.opts.events?.onError?.({ data: 150, target: this }); return; }
        if (window.__refuseAutoplay) return;
        this.playing = true;
        this.opts.events?.onStateChange?.({ data: State.PLAYING, target: this });
        if (window.__pauseOnSound && !this.muted) { window.__pauses = (window.__pauses || 0) + 1; setTimeout(() => this.stop(), 20); }
      }, 30);
    }
    destroy() { this.destroyed = true; this.playing = false; }
  }
  window.YT = { Player: FakePlayer, PlayerState: State };
});
// Never let the real script load; the stub is already in place.
await page.route('**://www.youtube.com/iframe_api', r =>
  r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));

let fails = 0;
const check = (n, ok, d = '') => { console.log(`  ${ok ? '✓' : '✗'} ${n}${d ? '  ' + d : ''}`); if (!ok) fails++; };

await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForSelector('.feed-card', { timeout: 25000 });

console.log('card 1');
const t0 = Date.now();
// Wait for the player to REPORT PLAYING, not merely to exist. The stub, like
// the real API, signals ready asynchronously, so reading immediately after
// construction caught it mid-start and failed on its own timing.
await page.waitForFunction(
  () => window.__players.some(p => p.playing && !p.destroyed), { timeout: 45000 },
).catch(() => {});
console.log(`   first player playing after ${((Date.now() - t0) / 1000).toFixed(1)}s`);
const p1 = await page.evaluate(() => window.__players.map(p => ({
  video: p.opts.videoId, vars: p.opts.playerVars, host: p.opts.host,
  destroyed: p.destroyed, muted: p.muted, playing: p.playing })));
check('a player was constructed for the centred card', p1.length === 1, `${p1.length} player(s)`);
if (p1[0]) {
  const v = p1[0].vars;
  check('mute=1 — iOS refuses inline autoplay otherwise', v.mute === 1);
  check('playsinline=1 — otherwise Safari goes fullscreen', v.playsinline === 1);
  check('autoplay=1', v.autoplay === 1);
  check('controls hidden', v.controls === 0);
  check('privacy host', /youtube-nocookie/.test(p1[0].host || ''), p1[0].host);
  check('starts muted', p1[0].muted === true);
  check('reached playing', p1[0].playing === true);
  console.log(`   video ${p1[0].video}`);
}

console.log('unmute control');
const unmute = page.locator('button[aria-label="Turn the sound on"]');
if (await unmute.count()) {
  await unmute.first().click();
  await page.waitForTimeout(200);
  const m = await page.evaluate(() => window.__players.filter(p => !p.destroyed).map(p => p.muted));
  check('tap-to-unmute reaches the player', m[0] === false, `muted=${m[0]}`);
} else { check('unmute control rendered', false, 'button not found'); }

/**
 * And the case that was broken: the browser refuses.
 *
 * iOS only honours unmuting inside a user gesture, so every card after the
 * first built its player programmatically and the unMute() call was silently
 * ignored. The old code called it and believed it, so you turned the sound on,
 * scrolled, and got silence from a speaker icon that said the sound was on.
 */
console.log('a refused unmute must not be reported as sound');
await page.evaluate(() => { window.__refuseUnmute = true; });
// Mute, then try to turn it back on against a player that will not comply.
const muteBtn = page.locator('button[aria-label="Mute the trailer"]');
if (await muteBtn.count()) {
  await muteBtn.first().click();
  await page.waitForTimeout(250);
  await page.locator('button[aria-label="Turn the sound on"]').first().click();
  await page.waitForTimeout(700);
  const said = await page.locator('button[aria-label*="Sound is blocked"]').count();
  check('the button admits the sound did not come on', said === 1,
        said ? 'says "tap for sound"' : 'still claims to be unmuted');
} else {
  check('the button admits the sound did not come on', false, 'no mute button to test with');
}
await page.evaluate(() => { window.__refuseUnmute = false; });

console.log('scrolling hands the same player the next video');
const sc = page.locator('.feed-scroll');
const h = await sc.evaluate(el => el.clientHeight);
await sc.evaluate((el, h) => el.scrollTo({ top: h, behavior: 'instant' }), h);
await page.waitForFunction(
  first => window.__players.at(-1).opts.videoId !== first && window.__players.at(-1).playing,
  p1[0]?.video, { timeout: 40000 },
).catch(() => {});
await page.waitForTimeout(600);

const after = await page.evaluate(() => ({
  total: window.__players.length,
  alive: window.__players.filter(p => !p.destroyed).length,
  videos: window.__players.map(p => `${p.opts.videoId}${p.destroyed ? ' (destroyed)' : ' (alive)'}`),
}));
// The invariant is that leaving a card destroys its player and never leaves
// two decoding at once. Whether the NEXT card has a player yet depends on its
// trailer resolving, and YouTube rate-limits this sandbox across repeated
// runs — that is not a fact about the teardown.
check('never more than one player alive', after.alive <= 1, `${after.alive} alive of ${after.total}`);
check('the video you left is not still playing', !after.videos.at(-1).startsWith(p1[0].video)
  || !await page.evaluate(() => window.__players.at(-1).playing), after.videos.at(-1));
console.log('   ' + after.videos.join(', '));

console.log('coverage across the first cards');
const keys = await page.evaluate(async () => {
  const names = [...document.querySelectorAll('.feed-card h2')].map(h => h.textContent.trim()).slice(0, 5);
  const out = [];
  for (const n of names) {
    // No `key` here, so this shares the by-name cache entry rather than the
    // feed's per-show one. Same answer, one search.
    const r = await fetch(`/api/trailer?name=${encodeURIComponent(n)}`);
    const j = await r.json();
    out.push({ name: n, key: j.key, source: j.source, confidence: j.confidence, reason: j.reason });
  }
  return out;
});
const got = keys.filter(k => k.key).length;
// A rate-limited lookup says nothing about whether a trailer exists, so it is
// not counted against the hit rate. Repeated test runs from one IP hit
// YouTube's consent wall; the Blobs cache means production searches each show
// once, ever.
const limited = keys.filter(k => k.reason === 'youtube_rate_limited').length;
const answered = keys.length - limited;
for (const k of keys) {
  const mark = k.key ? '✓' : k.reason === 'youtube_rate_limited' ? '~' : '·';
  console.log(`   ${mark} ${k.name.padEnd(24)} ${k.key || k.reason} ${k.source ? `(${k.source}, ${k.confidence})` : ''}`);
}
if (limited) console.log(`   ~ = rate limited, excluded from the hit rate (${limited} of ${keys.length})`);
check('most answered lookups find a trailer',
  answered === 0 || got >= Math.ceil(answered * 0.6), `${got}/${answered} answered`);

/**
 * The case Anja's iPhone actually hit: the embed loads and refuses to play.
 *
 * iOS blocks autoplay in Low Power Mode, in Low Data Mode, and when
 * Accessibility > Motion > Auto-Play Video Previews is off. The page cannot
 * see any of that: no event, no error, no flag. The card just showed a still
 * with no play button, which from the sofa is "the autoplay isn't working" and
 * from the code is indistinguishable from working.
 */
console.log('\nwhen the browser refuses to autoplay');
/**
 * Force a trailer key. In this sandbox every real lookup comes back
 * youtube_rate_limited, so there is no video to refuse to play and the card
 * correctly shows nothing at all. That is right behaviour and the wrong
 * starting point for this test.
 */
await page.route('**/api/trailer**', route => route.fulfill({
  status: 200, contentType: 'application/json',
  body: JSON.stringify({ key: 'dQw4w9WgXcQ', source: 'youtube-search',
                         confidence: 'high', title: 'Stub trailer',
                         channel: 'Test', why: ['stubbed for this test'],
                         fetchedAt: Date.now() }),
}));
console.log('\nsound left on, on a phone that only allows it from a tap');
await page.addInitScript(() => {
  window.__pauseOnSound = true;
  for (const [t, v] of [['pointerdown', true], ['click', true]]) addEventListener(t, () => {
    window.__tapping = v; setTimeout(() => { window.__tapping = false; }, 60); }, true);
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.locator('button[aria-label="Turn the sound on"]').first().click({ timeout: 30000 });
await page.waitForTimeout(300);
const live = () => page.evaluate(() => window.__players.filter(p => !p.destroyed).map(p => ({ playing: p.playing, muted: p.muted })));
check('a tap turns the sound on', (await live())[0]?.muted === false && (await live())[0]?.playing);
const next = async () => { await page.evaluate(() => { const r = document.querySelector('.feed-scroll');
  r.scrollTo({ top: r.scrollTop + r.clientHeight, behavior: 'instant' }); }); await page.waitForTimeout(1600); };
await next();
let l = await live();
check('the next trailer keeps playing when its sound is refused', l.length === 1 && l[0].playing && l[0].muted, JSON.stringify(l));
check('and offers the sound', await page.getByText('tap for sound').count() === 1);
await page.locator('button[aria-label^="Sound is blocked"]').click(); await page.waitForTimeout(700);
l = await live();
check('one tap brings it back', l[0].playing && !l[0].muted, JSON.stringify(l));
const before = await page.evaluate(() => window.__pauses);
await next(); await next(); l = await live();
check('later cards do not even stutter', l[0].playing && await page.evaluate(() => window.__pauses) === before);
await page.evaluate(() => window.__players.filter(p => !p.destroyed)[0].stop()); await page.waitForTimeout(500);
check('any other pause recovers too', (await live())[0].playing);
await page.evaluate(() => { window.__refuseVideos = 2; });
await next(); await page.waitForTimeout(1500);
check('a video YouTube refuses twice is asked for again', (await live()).filter(p => p.playing).length === 1);
await page.evaluate(() => { const p = window.__players.filter(q => !q.destroyed)[0]; p.playVideo = by => { if (by) p.constructor.prototype.playVideo.call(p, by); }; p.stop(); });
await page.waitForTimeout(6000);
check('and if it cannot, there is a play button', await page.locator('button[aria-label="Play the trailer"]').count() === 1);

await page.addInitScript(() => { window.__refuseAutoplay = true; });
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.feed-card', { timeout: 30000 });
// Enrichment has to land, then the 4.5s watchdog has to fire on top of it.
await page.waitForFunction(
  () => /Tap to play|would not load/.test(document.body.innerText),
  { timeout: 20000 }).catch(() => {});

const play = page.locator('button[aria-label="Play the trailer"]');
check('a play button appears instead of a silent still', await play.count() > 0,
      `${await play.count()} found`);
if (await play.count()) {
  const box = await play.first().boundingBox();
  check('and it is big enough to hit', box.height >= 44 && box.width >= 44,
        `${Math.round(box.width)}x${Math.round(box.height)}`);
  await play.first().click();
  await page.waitForTimeout(900);
  const playing = await page.evaluate(() =>
    Boolean(document.querySelector('iframe[data-fake-yt]')));
  check('tapping it starts the video', playing);
  check('and the button goes away once it is playing',
        await page.locator('button[aria-label="Play the trailer"]').count() === 0);
}
await page.evaluate(() => { window.__refuseAutoplay = false; });

console.log(`\n${fails ? `${fails} failure(s)` : 'trailer playback wiring behaves, and a refused autoplay is recoverable'}`);
await browser.close();
process.exit(fails ? 1 : 0);
