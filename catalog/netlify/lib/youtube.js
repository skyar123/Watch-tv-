/**
 * YouTube, the documented way first.
 *
 * Same shape as the PS5 catalog app, because it was learned the hard way
 * there: the public RSS feed needs no key but YouTube sometimes answers a
 * datacentre with 404s, so the Data API is asked first when YOUTUBE_API_KEY is
 * set and the keyless route is the fallback, never the other way round.
 *
 * What it costs, against a default allowance of 10,000 units a day:
 *   channels.list        1 unit per 50 channels, remembered in Blobs for good
 *   playlistItems.list   1 unit per channel
 *   search.list          100 units, so it is only used when the free route
 *                        has already failed
 *
 * The key is read at call time, never logged, and never sent to the browser.
 * It cannot see anyone's YouTube account: a key reads public data only.
 */
import { getStore } from '@netlify/blobs';

export const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
                  '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const API = 'https://www.googleapis.com/youtube/v3';

export const youtubeKey = () => process.env.YOUTUBE_API_KEY?.trim() || null;

/** A Blobs store, or null anywhere Blobs does not exist (local, tests). */
export const blobs = name => {
  try { return getStore({ name, consistency: 'strong' }); } catch { return null; }
};

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
export const decode = s => String(s ?? '')
  .replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ENTITIES[e])
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));

/** Says WHY Google refused, because a bad key and a spent one need different fixes. */
async function api(path, params) {
  const key = youtubeKey();
  if (!key) throw new Error('no_key');
  const qs = new URLSearchParams({ ...params, key });
  const res = await fetch(`${API}/${path}?${qs}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    const said = await res.json().catch(() => null);
    throw new Error(`youtube_api_${res.status}_${said?.error?.errors?.[0]?.reason || 'refused'}`);
  }
  return res.json();
}

/** ISO 8601 "PT2M31S" to "2:31", the form the scorers already read. */
export function clock(iso) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || '');
  if (!m) return null;
  const [h, min, s] = [m[1], m[2], m[3]].map(x => +(x || 0));
  return h ? `${h}:${String(min).padStart(2, '0')}:${String(s).padStart(2, '0')}`
           : `${min}:${String(s).padStart(2, '0')}`;
}

async function searchApi(query) {
  const found = await api('search', { part: 'snippet', type: 'video', maxResults: 15,
    q: query, relevanceLanguage: 'en', videoEmbeddable: 'true' });
  const ids = (found.items || []).map(i => i.id?.videoId).filter(Boolean);
  if (!ids.length) return [];
  const full = await api('videos', { part: 'snippet,contentDetails,statistics', id: ids.join(',') });
  return (full.items || []).map(v => ({
    id: v.id, title: decode(v.snippet?.title), channel: decode(v.snippet?.channelTitle),
    duration: clock(v.contentDetails?.duration), views: +(v.statistics?.viewCount || 0) || null,
  }));
}

async function searchPage(query) {
  const url = 'https://www.youtube.com/results?search_query=' +
              encodeURIComponent(query) + '&sp=EgIQAQ%253D%253D';
  const res = await fetch(url, {
    redirect: 'manual',
    headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(12000),
  });
  // A redirect here is the consent or rate-limit wall, not a real answer.
  if (res.status >= 300 && res.status < 400) throw new Error('youtube_rate_limited');
  if (!res.ok) throw new Error(`youtube_http_${res.status}`);
  const body = await res.text();
  const rows = [];
  for (const block of body.split('"videoRenderer":{').slice(1, 25)) {
    const near = block.slice(0, 9000);
    const id = near.match(/^"videoId":"([\w-]{11})"/)?.[1];
    const title = near.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/)?.[1];
    const channel = near.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/)?.[1];
    if (!id || !title || !channel) continue;
    try {
      const views = near.match(/"viewCountText":\{"simpleText":"([\d,]+) views"/)?.[1];
      rows.push({ id, title: JSON.parse(`"${title}"`), channel: JSON.parse(`"${channel}"`),
        duration: near.match(/"lengthText":\{"accessibility".*?"simpleText":"([\d:]+)"/)?.[1] || null,
        views: views ? +views.replace(/,/g, '') : null });
    } catch { /* an unescapable title: skip it rather than fail the search */ }
  }
  return rows;
}

/**
 * Search, free route first. The Data API costs a hundredth of the day's
 * allowance per search, so it is the net rather than the trapeze.
 */
export async function searchYouTube(query) {
  try {
    const rows = await searchPage(query);
    if (rows.length) return rows;
  } catch (e) {
    if (!youtubeKey()) throw e;
  }
  return youtubeKey() ? searchApi(query) : [];
}

/** Uploads playlist per channel. Never changes, so it is looked up once. */
async function uploadsFor(channels) {
  const store = blobs('youtube');
  const known = (await store?.get('uploads', { type: 'json' }).catch(() => null)) || {};
  const missing = channels.filter(c => !known[c.id]);
  if (missing.length) {
    const doc = await api('channels', { part: 'contentDetails', maxResults: 50,
      id: missing.slice(0, 50).map(c => c.id).join(',') });
    for (const it of doc.items || []) {
      const up = it.contentDetails?.relatedPlaylists?.uploads;
      if (up) known[it.id] = up;
    }
    await store?.setJSON('uploads', known).catch(() => {});
  }
  return known;
}

async function latestApi(channel, playlist) {
  const doc = await api('playlistItems', { part: 'snippet', maxResults: 15, playlistId: playlist });
  return (doc.items || []).map(i => ({
    id: i.snippet?.resourceId?.videoId, title: decode(i.snippet?.title), channel: channel.name,
    at: Date.parse(i.snippet?.publishedAt) || null,
  }));
}

async function latestRss(channel) {
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channel.id}`,
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`rss_${res.status}`);
  const xml = await res.text();
  return (xml.match(/<entry>[\s\S]*?<\/entry>/g) || []).map(e => ({
    id: e.match(/<yt:videoId>([\w-]{11})</)?.[1],
    title: decode(e.match(/<title>([\s\S]*?)<\/title>/)?.[1]),
    channel: channel.name,
    at: Date.parse(e.match(/<published>([^<]+)</)?.[1]) || null,
  }));
}

/** Newest uploads across channels, with a per-channel account of what failed. */
export async function latestUploads(channels) {
  let uploads = null, problem = null;
  if (youtubeKey()) {
    try { uploads = await uploadsFor(channels); } catch (e) { problem = e.message; }
  }
  const sources = [];
  const lists = await Promise.all(channels.map(async c => {
    if (uploads?.[c.id]) {
      try {
        const rows = await latestApi(c, uploads[c.id]);
        sources.push({ name: c.name, ok: true, via: 'api' });
        return rows;
      } catch (e) { problem = e.message; }
    }
    try {
      const rows = await latestRss(c);
      sources.push({ name: c.name, ok: true, via: 'feed' });
      return rows;
    } catch (e) {
      sources.push({ name: c.name, ok: false, reason: e.message });
      return [];
    }
  }));
  return { rows: lists.flat().filter(r => r.id && r.title), sources, problem };
}
