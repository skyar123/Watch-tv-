/**
 * GET /api/goss: TV chatter in bursts. The press, critics on Bluesky,
 * podcasts, and the networks' own trailers, sorted by what sort of thing it is.
 *
 * Nothing is restated as fact. Every burst keeps whoever said it and links
 * back to them. A source that fails is named in `sources`, never dropped.
 */
import { VOICES, PODCASTS } from '../../src/data/feeds.js';
import { classify, isTV, offAir, isPromo, interleave, tagStories } from '../../src/lib/goss.js';
import { loadFeeds, strip, UA } from './news.js';
import { loadDrops } from './drops.js';

const DAY = 864e5;
const BSKY = 'https://api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed';
/** These two cover films and games as much as television. */
const MIXED = new Set(['AV Club', 'Polygon']);
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 3).trimEnd()}...` : s);

/**
 * A picture the right size for a phone. Feeds hand over either a postage
 * stamp or a six megabyte original; most of these hosts resize on request and
 * the rest ignore being asked.
 */
export function sized(url, px = 800) {
  if (!/^https?:/.test(url || '')) return null;
  try {
    const u = new URL(url.replace(/&amp;|&#0?38;/g, '&').replace(/^http:/, 'https:')
      .replace(/-\d{2,4}x\d{2,4}(?=\.(?:jpe?g|png|webp))/i, ''));
    for (const k of ['w', 'width', 'h', 'height', 'resize', 'fit', 'crop']) u.searchParams.delete(k);
    // This one has a stamp or a three megabyte poster and nothing between.
    if (u.host === 'xtramagazine.com') return null;
    u.searchParams.set('w', px); u.searchParams.set('width', px);
    return u.href;
  } catch { return null; }
}

async function press(cutoff) {
  const results = await loadFeeds();
  const rows = results.flatMap(r => r.items.slice(0, 25).map(i => {
    const text = `${i.title} ${i.summary}`;
    const tv = r.source.tag === 'tv' && !MIXED.has(r.source.name) ? !offAir(text) : isTV(text);
    return { kind: classify(i.title, tv), channel: 'press', source: i.source, tone: i.sourceTag, tv,
      title: i.title, summary: i.summary, link: i.url, image: sized(i.image), at: i.publishedAt, heat: 0 };
  })).filter(b => b.at > cutoff && !isPromo(b.title) && (b.tv || b.tone === 'queer'));
  return { rows, sources: results.map(r => ({ name: r.source.name, ok: r.ok, reason: r.reason })) };
}

export function postToBurst(entry, voice, cutoff) {
  const post = entry.post, rec = post?.record || {}, text = String(rec.text || '').trim();
  const at = Date.parse(rec.createdAt);
  if (!text || rec.reply || entry.reason || !(at > cutoff) || (post.likeCount || 0) < 8) return null;
  if (rec.langs?.length && !rec.langs.some(l => l.startsWith('en'))) return null;
  const embed = post.embed || {}, card = embed.external || embed.media?.external;
  const all = `${text} ${card?.title || ''} ${card?.description || ''}`;
  if (isPromo(all) || !isTV(all)) return null;
  const said = text.replace(/\b(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)+\/\S*/g, '').replace(/\s+/g, ' ').trim();
  if (said.length < 40) return null;
  return {
    kind: classify(all), channel: 'bluesky', source: 'Bluesky', tv: true, tone: voice.tag || null,
    note: voice.note,
    author: post.author.handle, authorName: post.author.displayName || post.author.handle, avatar: post.author.avatar || null,
    title: cut(said, 300), summary: '', at,
    link: `https://bsky.app/profile/${post.author.handle}/post/${post.uri.split('/').pop()}`,
    outside: card?.uri || null,
    image: embed.images?.[0]?.thumb || embed.media?.images?.[0]?.thumb || card?.thumb || null,
    heat: (post.likeCount || 0) + (post.repostCount || 0) * 3,
  };
}

async function bluesky(cutoff) {
  let down = 0;
  const lists = await Promise.all(VOICES.map(async v => {
    try {
      const qs = new URLSearchParams({ actor: v.handle, limit: '30', filter: 'posts_no_replies' });
      const res = await fetch(`${BSKY}?${qs}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const kept = ((await res.json()).feed || []).map(e => postToBurst(e, v, cutoff)).filter(Boolean);
      return kept.sort((a, b) => b.heat - a.heat).slice(0, 6);
    } catch { down++; return []; }
  }));
  return { rows: lists.flat(), sources: [{ name: 'Bluesky', ok: down < VOICES.length / 2,
    reason: down ? `${down} of ${VOICES.length} accounts did not answer` : null }] };
}

/** The first part of a feed. These run to 5 MB, and the new episodes are at the top. */
async function head(url, max = 400_000) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const reader = res.body.getReader(), dec = new TextDecoder();
  let out = '';
  while (out.length < max) {
    const { done, value } = await reader.read();
    if (done) break;
    out += dec.decode(value, { stream: true });
  }
  reader.cancel().catch(() => {});
  return out;
}

export function episodes(xml, pod, cutoff) {
  const get = (x, n) => strip(x.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`, 'i'))?.[1]);
  return (xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || []).slice(0, 4).map(x => {
    const title = get(x, 'title'), summary = cut(get(x, 'itunes:summary') || get(x, 'description'), 240);
    const link = get(x, 'link') || x.match(/<enclosure[^>]*url=["']([^"']+)/i)?.[1];
    return { kind: 'pod', channel: 'pod', source: pod.name, tone: pod.tag || null,
      tv: pod.mixed ? isTV(`${title} ${summary}`) : true, note: 'Podcast', title, summary,
      link: link?.replace(/&amp;/g, '&'), at: Date.parse(get(x, 'pubDate')) || null, heat: 0,
      image: pod.art ? `https://is1-ssl.mzstatic.com/image/thumb/${pod.art}/300x300bb.jpg` : null };
  }).filter(e => e.title && e.link && e.at > cutoff && e.tv);
}

async function podcasts(cutoff) {
  const sources = [];
  const lists = await Promise.all(PODCASTS.map(async p => {
    try {
      const rows = episodes(await head(p.url), p, cutoff);
      sources.push({ name: p.name, ok: true });
      return rows;
    } catch (e) { sources.push({ name: p.name, ok: false, reason: e.name === 'TimeoutError' ? 'timed out' : e.message }); return []; }
  }));
  return { rows: lists.flat(), sources };
}

async function trailers(cutoff) {
  const d = await loadDrops();
  const rows = d.items.filter(i => i.at > cutoff).slice(0, 40).map(i => ({
    kind: 'trailer', channel: 'youtube', source: i.channel, tv: true, tone: null, title: i.title, summary: '',
    link: `https://www.youtube.com/watch?v=${i.id}`, showName: i.show, at: i.at, heat: 0,
    image: `https://i.ytimg.com/vi/${i.id}/hqdefault.jpg` }));
  const down = (d.sources || []).filter(s => !s.ok).length;
  return { rows, sources: [{ name: 'YouTube trailers', ok: down * 2 < (d.sources || []).length,
    reason: down ? `${down} channels did not answer` : null }] };
}

const key = t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 70);

export async function loadGoss(now = Date.now()) {
  const parts = await Promise.all([
    ['Press', press(now - 7 * DAY)], ['Bluesky', bluesky(now - 7 * DAY)],
    ['Podcasts', podcasts(now - 12 * DAY)], ['YouTube trailers', trailers(now - 21 * DAY)],
  ].map(([name, p]) => p.catch(e => ({ rows: [], sources: [{ name, ok: false, reason: e.message }] }))));
  const seen = new Set();
  const rows = parts.flatMap(p => p.rows).sort((a, b) => b.heat - a.heat || b.at - a.at)
    .filter(b => { const k = key(b.title); if (seen.has(k) || seen.has(b.link)) return false; seen.add(k); seen.add(b.link); return true; });
  const told = new Map(tagStories(rows.filter(b => b.channel === 'press')).map(b => [b.link, b]));
  const bursts = interleave(rows.map(b => told.get(b.link) || b).sort((a, b) => b.at - a.at)).slice(0, 260);
  return { bursts, sources: parts.flatMap(p => p.sources), fetchedAt: now };
}

export default async () => {
  const doc = await loadGoss();
  return Response.json(doc, { headers: {
    'Cache-Control': 'public, max-age=60',
    // Asking forty places takes seconds. The edge keeps the last answer and
    // refreshes it behind the reader, so nobody waits for it twice.
    ...(doc.bursts.length > 20
      ? { 'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=600, stale-while-revalidate=86400' }
      : { 'Netlify-CDN-Cache-Control': 'no-store' }),
  } });
};

export const config = { path: '/api/goss' };
