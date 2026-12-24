/**
 * Transport shim for the screenshot harness.
 *
 * This sandbox's bundled Chromium cannot negotiate TLS through the egress
 * proxy, but Node can. So we intercept the app's outbound calls and fulfil them
 * with a real live fetch from Node.
 *
 * This is a transport shim, NOT a fixture. The bytes come from api.tvmaze.com
 * and the real RSS feeds on each run, and the app's own code path is untouched:
 * it still calls fetch() against the same URLs and parses the same payloads.
 * /api/news is answered by importing the actual Netlify function, so the
 * screenshots exercise the shipped parser rather than a stand-in.
 */
import { handler as newsHandler } from '../netlify/functions/news.js';

export async function installLiveApiShim(page, { tmdbKey = process.env.TMDB_API_KEY } = {}) {
  const stats = { tvmaze: 0, images: 0, news: 0, tmdb: 0, trailers: 0, failed: 0 };

  // The catalogue is a static file in dist; the preview server serves it, so
  // nothing to intercept. Left as a note because its absence here is easy to
  // mistake for a missing route.

  await page.route('**://api.tvmaze.com/**', async route => {
    try {
      const res = await fetch(route.request().url(), {
        headers: { 'User-Agent': 'tonight/shots' },
        signal: AbortSignal.timeout(20000),
      });
      stats.tvmaze++;
      await route.fulfill({
        status: res.status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: await res.text(),
      });
    } catch {
      stats.failed++;
      await route.abort();
    }
  });

  // Artwork lives on other hosts and needs the same treatment, or every card
  // in the screenshots is an empty rectangle.
  const IMAGE_HOSTS = ['**://static.tvmaze.com/**', '**://image.tmdb.org/**'];
  for (const pattern of IMAGE_HOSTS) {
    await page.route(pattern, async route => {
      try {
        const res = await fetch(route.request().url(), { signal: AbortSignal.timeout(25000) });
        const buf = Buffer.from(await res.arrayBuffer());
        stats.images++;
        await route.fulfill({
          status: res.status, body: buf,
          contentType: res.headers.get('content-type') || 'image/jpeg',
          headers: { 'access-control-allow-origin': '*' },
        });
      } catch { stats.failed++; await route.abort(); }
    });
  }

  await page.route('**/api/news**', async route => {
    const url = new URL(route.request().url());
    const res = await newsHandler({
      queryStringParameters: Object.fromEntries(url.searchParams),
    });
    stats.news++;
    await route.fulfill({ status: res.statusCode, contentType: 'application/json', body: res.body });
  });

  await page.route('**/api/trailer**', async route => {
    const { resolveTrailer } = await import('../netlify/functions/trailer.js');
    const q = Object.fromEntries(new URL(route.request().url()).searchParams);
    const out = await resolveTrailer({ name: q.name, year: q.year || null, tmdbId: q.tmdbId || null });
    stats.trailers++;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  });

  await page.route('**/api/videos**', async route => {
    const { default: videos } = await import('../netlify/functions/videos.js');
    const res = await videos(new Request(route.request().url()));
    await route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
  });
  await page.route('**/api/goss**', async route => {
    const { default: goss } = await import('../netlify/functions/goss.js');
    const res = await goss();
    await route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
  });
  await page.route('**/api/drops**', async route => {
    const { default: drops } = await import('../netlify/functions/drops.js');
    const res = await drops();
    await route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
  });

  // Sync needs Netlify Blobs, which does not exist here. Answer the way the
  // deploy answers when Blobs is missing, so the UI path is the real one.
  await page.route('**/api/household**', route => route.fulfill({
    status: 503, contentType: 'application/json',
    body: JSON.stringify({ error: 'blobs_unavailable',
      message: 'Sync needs Netlify Blobs, which is not available on this deploy.' }),
  }));

  await page.route('**/api/tmdb**', async route => {
    stats.tmdb++;
    if (!tmdbKey) {
      // Exactly what the deployed function returns with no key set. The
      // screenshots then show the real degraded state rather than a fake one.
      return route.fulfill({
        status: 503, contentType: 'application/json',
        body: JSON.stringify({
          error: 'tmdb_key_missing',
          message: 'TMDB_API_KEY is not set on this deploy. Trailers, watch providers ' +
                   'and the Canceled status are unavailable until it is.',
        }),
      });
    }
    const { handler } = await import('../netlify/functions/tmdb.js');
    const url = new URL(route.request().url());
    const res = await handler({ queryStringParameters: Object.fromEntries(url.searchParams) });
    return route.fulfill({ status: res.statusCode, contentType: 'application/json', body: res.body });
  });

  return stats;
}

/**
 * Skip the "who has this phone?" screen.
 *
 * The app asks once, before it shows anything, which is right for two people
 * sharing a link and wrong for a test that wants to be looking at the feed on
 * line one. This seeds the answer before any script runs, so a test opts out of
 * the question rather than clicking through it every time.
 *
 * scripts/test-household.mjs deliberately does NOT call this: the question is
 * the thing it is testing.
 */
export async function skipFirstRun(page, { profile = 'p1', startTab = 'feed' } = {}) {
  await page.addInitScript(({ active, startTab }) => {
    try {
      const raw = localStorage.getItem('tonight:v2');
      const s = raw ? JSON.parse(raw) : {};
      localStorage.setItem('tonight:v2',
        JSON.stringify({ ...s, active: s.active || active, introSeen: true, pairFirst: true, startTab }));
    } catch { /* a locked-down storage is the test's problem, not this helper's */ }
  }, { active: profile, startTab });
}
