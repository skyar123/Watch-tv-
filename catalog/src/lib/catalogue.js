/**
 * The baked catalogue: 27,590 shows instead of the 250 the app used to rank.
 *
 * The old feed fetched /shows?page=0 at runtime — page zero of a 378-page
 * index — so every recommendation was drawn from 0.3% of TVmaze. That is the
 * single biggest reason the feed felt thin, and no amount of clever ranking
 * fixes a candidate pool that small.
 *
 * Two files, because 1.1 MB gzipped is a long stare at an empty screen:
 *   catalogue-core.json   6,000 most popular, 235 kB gzipped — the feed starts
 *   catalogue.json       21,590 more, 860 kB gzipped — arrives behind it
 *
 * Both are content-addressed by the deploy and cached by the service worker,
 * so this is a first-visit cost only.
 */
import { normaliseStatus } from './tvmaze.js';

const IMG = 'https://static.tvmaze.com/uploads/images/medium_portrait/';
const STATUS = { 1: 'Running', 2: 'Ended', 3: 'To Be Determined', 4: 'In Development' };

/** Expand one baked row into the shape the rest of the app already speaks. */
export function hydrate(r) {
  return {
    key: `tvmaze:${r.i}`,
    tvmazeId: r.i,
    name: r.n,
    genres: r.g || [],
    rating: r.r ?? null,
    averageRuntime: r.t ?? null,
    // Full date when the bake had one (recent shows), otherwise just the year.
    // Everything downstream reads String(premiered).slice(0, 4) for the year,
    // which is true of both shapes.
    premiered: r.f || (r.p ? String(r.p) : null),
    ended: r.e ? String(r.e) : null,
    status: normaliseStatus(STATUS[r.s] || 'Unknown'),
    rawStatus: STATUS[r.s] || 'Unknown',
    weight: r.w ?? 0,
    network: r.c || null,
    type: r.y || 'Scripted',            // omitted in the bake when it is Scripted
    language: r.l || 'English',         // omitted when it is English
    poster: IMG + r.m,
    backdrop: null,                     // fetched per show when a card comes into view
    imdbId: r.d || null,
    // TVmaze has an episode scheduled for it: this is on the air right now.
    airing: Boolean(r.a),
    summary: '',                        // fetched with the full record on demand
    episodes: null,
    isWeb: false,
    schedule: null,
    officialSite: null,
    thetvdbId: null,
    tmdbId: null,
  };
}

async function loadTier(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const doc = await res.json();
  // In slices: all 75,000 at once stopped the phone answering a touch.
  const shows = [];
  for (let i = 0; i < doc.shows.length; i += 3000) {
    for (const r of doc.shows.slice(i, i + 3000)) shows.push(hydrate(r));
    await new Promise(r => setTimeout(r, 0));
  }
  return { shows, meta: doc };
}

/**
 * Load the core, hand it back immediately, then load the tail and hand back
 * the whole thing. The caller renders twice rather than waiting once.
 *
 * @param {(shows, meta) => void} onTier called with core, then with everything
 */
/**
 * Where the index actually lives right now.
 *
 * A 150-byte manifest, fetched fresh, naming two content-addressed files. The
 * files can then be cached hard and for ever, because a new bake is a new name
 * rather than new bytes under an old one.
 *
 * Without this the catalogue was a fixed URL the service worker held for a day,
 * so a phone that had been opened before a re-bake kept serving the old index:
 * 32,138 shows when the server had 81,249, with nothing in the app to say so.
 * Falls back to the unhashed paths, so an old deploy or a missing manifest
 * still loads something rather than nothing.
 */
async function resolveTiers() {
  try {
    const res = await fetch('/catalogue-manifest.json', { cache: 'no-cache',
                                                          signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const m = await res.json();
      if (m?.core && m?.rest) return { core: m.core, rest: m.rest, bakedAt: m.bakedAt };
    }
  } catch { /* fall through to the fixed paths */ }
  return { core: '/catalogue-core.json', rest: '/catalogue.json', bakedAt: null };
}

export async function loadCatalogue(onTier) {
  const where = await resolveTiers();
  const core = await loadTier(where.core);
  onTier(core.shows, { ...core.meta, loaded: 'core' });

  try {
    const rest = await loadTier(where.rest);
    const all = core.shows.concat(rest.shows);
    await onTier(all, { ...rest.meta, loaded: 'all' });
    return { shows: all, meta: rest.meta };
  } catch (e) {
    // A failed tail is not a failed app: the core is a perfectly good catalogue.
    onTier(core.shows, { ...core.meta, loaded: 'core', tailError: e.message });
    return { shows: core.shows, meta: { ...core.meta, tailError: e.message } };
  }
}

/**
 * Apply the nightly delta over a baked catalogue.
 *
 * The baked index is a snapshot and starts ageing the moment it is written.
 * TVmaze publishes exactly what changed, for the whole database, in one small
 * request (/updates/shows?since=day: 335 ids today), so a scheduled function
 * collects those nightly and this merges them in. The app is never more than a
 * day behind its source without anything being rebuilt or redeployed.
 *
 * Replace by id, append what is new, and say what moved. Returns the same
 * array when the delta is empty, so a caller can tell nothing happened.
 */
export function applyDelta(shows, delta) {
  if (!delta?.shows?.length) return { shows, updated: 0, added: 0 };
  const byId = new Map(shows.map(s => [s.tvmazeId, s]));
  let updated = 0, added = 0;
  for (const row of delta.shows) {
    const next = hydrate(row);
    if (byId.has(next.tvmazeId)) updated++; else added++;
    byId.set(next.tvmazeId, next);
  }
  // Keep the baked order and put genuinely new shows on the end; the ranker
  // sorts everything anyway, so this only has to be stable and cheap.
  const out = shows.map(s => byId.get(s.tvmazeId) || s);
  const seen = new Set(shows.map(s => s.tvmazeId));
  for (const row of delta.shows) if (!seen.has(row.i)) out.push(byId.get(row.i));
  return { shows: out, updated, added };
}

/** Fetch the delta. Never fatal: a stale catalogue still works. */
export async function loadDelta(url = '/api/catalogue-delta') {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch {
    return null;
  }
}

/** Local search over the loaded catalogue — instant, offline, no request. */
export function searchLocal(shows, q, limit = 40) {
  const needle = q.trim().toLowerCase();
  if (needle.length < 2) return [];
  const starts = [], contains = [];
  for (const s of shows) {
    const n = s.name.toLowerCase();
    if (n.startsWith(needle)) starts.push(s);
    else if (n.includes(needle)) contains.push(s);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains]
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))
    .slice(0, limit);
}
