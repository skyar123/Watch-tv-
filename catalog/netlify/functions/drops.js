/**
 * New trailers, straight from the channels that publish them.
 *
 * Only trailers and teasers survive: these channels post forty clips and
 * Shorts for every trailer, and a clip from a show you have not seen is a
 * spoiler, not help deciding.
 */
import { CHANNELS } from '../../src/data/channels.js';
import { latestUploads, blobs, youtubeKey } from '../lib/youtube.js';

const FRESH_MS = 60 * 60 * 1000;
const WINDOW_MS = 45 * 24 * 60 * 60 * 1000;
const TRAILER = /\b(trailer|teaser|first look|sneak peek)\b/i;
const NOISE = /#shorts|\breaction\b|\bbreakdown\b|\breacts?\b|\bbehind the scenes\b|\bfeaturette\b|\bepisode \d+/i;

export const isTrailer = t => TRAILER.test(t) && !NOISE.test(t);

/** "The Pitt Season 3 | Official Trailer | HBO Max" -> "The Pitt" */
export function showNameIn(title) {
  return String(title).split(/\s*[|–—]\s*|\s+-\s+/)[0]
    .replace(/\b(official|final|new)?\s*(teaser|trailer)\b.*$/i, '')
    .replace(/[:,]?\s*\b(the\s+)?(final\s+season|(limited\s+)?series|season\s+\w+|part\s+\w+|volume\s+\w+)\b.*$/i, '')
    .replace(/\s+(starring|feat\.?|first look|sneak peek)\b.*$/i, '')
    .replace(/\s*\(\d{4}\)\s*$/, '').replace(/[“”"]/g, '').trim();
}

/** One trailer per show per kind: four channels post the same one in an hour. */
export function tidy(rows, now = Date.now()) {
  const seen = new Set();
  return rows
    .filter(r => isTrailer(r.title) && r.at && now - r.at < WINDOW_MS)
    .sort((a, b) => b.at - a.at)
    .map(r => ({ ...r, show: showNameIn(r.title) }))
    .filter(r => {
      const k = (r.show || r.title).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (!k || seen.has(k)) return false;
      seen.add(k); return true;
    });
}

export async function loadDrops() {
  const store = blobs('youtube');
  const hit = await store?.get('drops', { type: 'json' }).catch(() => null);
  if (hit && Date.now() - hit.fetchedAt < FRESH_MS) return { ...hit, cached: true };
  const { rows, sources, problem } = await latestUploads(CHANNELS);
  const items = tidy(rows).slice(0, 80);
  // Nothing back is a failure of the asking, so the last good answer stands.
  if (!rows.length && hit) return { ...hit, cached: true, stale: true };
  const doc = { items, sources, problem, usingKey: Boolean(youtubeKey()), fetchedAt: Date.now() };
  if (rows.length) await store?.setJSON('drops', doc).catch(() => {});
  return doc;
}

export default async () => Response.json(await loadDrops(),
  { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=900' } });

export const config = { path: '/api/drops' };
