/**
 * Keep the catalogue current without redeploying the app.
 *
 * The baked index is a snapshot of TVmaze taken at build time. It is 81,249
 * shows and it starts going stale the moment it is written: new shows appear,
 * ratings move, statuses change from Running to Ended. Re-baking means a
 * rebuild and a 3 MB redeploy, which is not something anyone is going to do
 * daily, so in practice the app would drift further behind every week.
 *
 * TVmaze solves this properly and it is worth saying how, because it is the
 * kind of endpoint most APIs do not have:
 *
 *   GET /updates/shows?since=day
 *
 * returns a plain map of show id to last-updated timestamp for EVERY show that
 * changed, across the whole 90,030-show database, in one small request. Today
 * that is 335 ids. A week is 1,483. A month is 3,780. So the delta is not
 * something to compute or guess at: it is handed over, exactly, for free.
 *
 * This runs nightly, asks what changed, fetches only those shows, and keeps a
 * rolling delta in Netlify Blobs. The client loads the baked index as before
 * and then merges the delta over the top, so the app is never more than a day
 * behind and nothing has to be rebuilt or redeployed for that to be true.
 *
 * Deliberately bounded. If TVmaze ever reports an implausible number of
 * changes, that is a sign something is wrong upstream rather than an
 * instruction to make ten thousand requests, so it stops and says so.
 */
import { getStore } from '@netlify/blobs';

const UA = 'tonight/refresh-catalogue';
const IMG = 'https://static.tvmaze.com/uploads/images/medium_portrait/';
const KEY = 'delta-v1';
/** How much history the delta carries. Beyond this, a re-bake is the answer. */
const WINDOW_DAYS = 30;
/** A day's worth of change is a few hundred shows. Ten times that is a fault. */
const SANE_MAX = 4000;

const STATUS = { Running: 1, Ended: 2, 'To Be Determined': 3, 'In Development': 4 };

/** Exactly the shape scripts/bake-catalogue.mjs writes, so the client merges blind. */
const trim = s => ({
  i: s.id,
  n: s.name,
  g: s.genres?.length ? s.genres : undefined,
  r: s.rating?.average ?? undefined,
  t: s.averageRuntime ?? s.runtime ?? undefined,
  p: s.premiered ? +s.premiered.slice(0, 4) : undefined,
  e: s.ended ? +s.ended.slice(0, 4) : undefined,
  s: STATUS[s.status] ?? 0,
  w: s.weight ?? undefined,
  c: (s.webChannel || s.network)?.name || undefined,
  y: s.type !== 'Scripted' ? s.type : undefined,
  l: s.language !== 'English' ? s.language : undefined,
  m: s.image.medium.replace(IMG, ''),
  d: s.externals?.imdb || undefined,
  f: s.premiered || undefined,
  a: s._links?.nextepisode ? 1 : undefined,
});

const get = async (url, attempt = 0) => {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  } catch (e) {
    if (attempt >= 3) throw e;
    await new Promise(r => setTimeout(r, 500 * 2 ** attempt));
    return get(url, attempt + 1);
  }
};

export default async () => {
  const store = getStore({ name: 'catalogue', consistency: 'strong' });
  const prev = (await store.get(KEY, { type: 'json' })) || { shows: {}, runs: [] };

  const changed = await get('https://api.tvmaze.com/updates/shows?since=day');
  const ids = Object.keys(changed || {});
  if (ids.length > SANE_MAX) {
    return Response.json({
      ok: false, reason: 'implausible_delta', count: ids.length,
      note: `TVmaze reported ${ids.length} shows changed in a day. A normal day is ` +
            `a few hundred. Refusing to fetch them rather than hammering the API ` +
            `on the strength of a number that looks wrong.`,
    }, { status: 200 });
  }

  // Fetch the changed shows a few at a time. Only ones with artwork make it,
  // which is the same rule the bake uses: a card with no picture is not
  // something the app can show.
  const shows = { ...prev.shows };
  let fetched = 0, kept = 0, gone = 0;
  const queue = ids.slice();
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (queue.length) {
      const id = queue.pop();
      try {
        const raw = await get(`https://api.tvmaze.com/shows/${id}`);
        fetched++;
        if (!raw) { delete shows[id]; gone++; continue; }   // deleted upstream
        if (!raw.image?.medium) { delete shows[id]; continue; }
        shows[id] = { ...trim(raw), _at: Date.now() };
        kept++;
      } catch { /* one show failing is not worth failing the run over */ }
    }
  }));

  // Drop anything older than the window: past that, the answer is a re-bake.
  const cutoff = Date.now() - WINDOW_DAYS * 86400000;
  for (const [id, row] of Object.entries(shows)) {
    if ((row._at || 0) < cutoff) delete shows[id];
  }

  const runs = [...(prev.runs || []), { at: Date.now(), reported: ids.length, fetched, kept, gone }]
    .slice(-30);
  await store.setJSON(KEY, { version: 1, updatedAt: Date.now(), shows, runs });

  return Response.json({ ok: true, reported: ids.length, fetched, kept, gone,
                         carrying: Object.keys(shows).length });
};

export const config = { schedule: '@daily' };
