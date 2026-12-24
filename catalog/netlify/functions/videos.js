/**
 * "Is it worth watching?", answered by people who watched it.
 *
 * A trailer is an advert. A review is the thing you would actually ask a
 * friend for, so this finds spoken reviews of one show. Anything that says it
 * explains the ending, recaps, or covers a later season is dropped: a review
 * that spoils the show has cost you the show.
 */
import { searchYouTube, blobs } from '../lib/youtube.js';

const HIT_MS = 14 * 24 * 60 * 60 * 1000;
const MISS_MS = 24 * 60 * 60 * 1000;
const norm = s => String(s || '').toLowerCase().replace(/[’']/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

const REVIEW = /\b(review|worth (?:it|watching|your time)|should you watch|why you should|non spoiler|spoiler free)\b/;
const SPOILS = /\b(ending|explained|recap|breakdown|finale|reaction|reacts?|episode \d+|ep \d+|theory|theories|every death|full spoilers?|with spoilers|spoiler review|trailer review|book|books|novel|manga|graphic novel|vol|game|blu ray|dvd)\b/;
const LATER = /\b(season|series) ([2-9]|two|three|four|five|six|final)\b/;

const seconds = d => String(d || '').split(':').map(Number).reduce((a, n) => a * 60 + n, 0);

export function rankReviews(rows, name) {
  const n = norm(name);
  const words = n.split(' ').length;
  return rows.map(r => {
    const t = norm(r.title);
    if (!` ${t} `.includes(` ${n} `) || !REVIEW.test(t) || SPOILS.test(t) || LATER.test(t)) return null;
    const secs = seconds(r.duration);
    if (secs && (secs < 60 || secs > 45 * 60)) return null;
    // A one-word title is somebody else's word too, so it has to lead.
    if (words === 1 && !t.startsWith(n) && !/\b(tv|series|show|season)\b/.test(t)) return null;
    const spoilerFree = /\b(non spoiler|spoiler free|no spoilers?)\b/.test(t);
    const score = (spoilerFree ? 3 : 0) + (t.startsWith(n) ? 1.5 : 0) +
      Math.log10((r.views || 100) + 10) * 0.8 + (secs && secs < 15 * 60 ? 0.5 : 0);
    return { ...r, spoilerFree, score };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 5);
}

const memo = new Map();
export async function resolveReviews(name, year) {
  const key = `reviews|${norm(name)}|${year || ''}`.replace(/[^a-z0-9|]+/g, '-').slice(0, 180);
  const store = blobs('youtube');
  const hit = memo.get(key) || await store?.get(key, { type: 'json' }).catch(() => null);
  if (hit && Date.now() - hit.fetchedAt < (hit.items.length ? HIT_MS : MISS_MS)) return hit;
  try {
    const rows = await searchYouTube(`${name} ${year || ''} tv series review spoiler free`);
    const doc = { items: rankReviews(rows, name), fetchedAt: Date.now() };
    memo.set(key, doc);
    await store?.setJSON(key, doc).catch(() => {});
    return doc;
  } catch (e) {
    return { items: [], reason: e.message, fetchedAt: Date.now() };   // never cached
  }
}

export default async req => {
  const p = new URL(req.url).searchParams;
  const name = (p.get('name') || '').trim().slice(0, 120);
  if (!name) return Response.json({ error: 'name_required' }, { status: 400 });
  const year = /^\d{4}$/.test(p.get('year') || '') ? p.get('year') : null;
  return Response.json(await resolveReviews(name, year),
    { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=3600' } });
};

export const config = { path: '/api/videos' };
