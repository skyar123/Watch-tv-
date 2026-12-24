/**
 * A taste, carried in a link.
 *
 * Ratings are somebody's, so they are not in this code. (Once loaded, household
 * sync stores them with everything else, behind the household code.)
 * They travel after the # in the address, which browsers never send anywhere,
 * and are written into this phone when you say so.
 *
 *   { l:[ids loved], f:[ids fine], m:[ids meh], w:[ids to watch],
 *     s:[services], n:{tag: nudge}, en:1 if English only, at:ms }
 */
import { ratingOf } from './votes.js';
import { TAGS } from './tags.js';
import { homeOf, subscribedIds } from './services.js';

const PARAM = 'taste=';
const ids = a => (Array.isArray(a) ? a : []).map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 2000);

export function clean(t) {
  if (!t || typeof t !== 'object') return null;
  const out = { l: ids(t.l), f: ids(t.f), m: ids(t.m), w: ids(t.w),
    s: (Array.isArray(t.s) ? t.s : []).map(String).slice(0, 40), en: Boolean(t.en),
    n: Object.fromEntries(Object.entries(t.n || {})
      .filter(([k, v]) => TAGS.includes(k) && Number.isFinite(v)).map(([k, v]) => [k, Math.max(-1, Math.min(1, v))])),
    at: Math.min(Number(t.at) || Date.now(), Date.now()) };
  return out.l.length + out.f.length + out.m.length + out.w.length ? out : null;
}

export const encode = t => btoa(JSON.stringify(t)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function decode(s) {
  try { return clean(JSON.parse(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')))); } catch { return null; }
}

/** Take it from the address bar, once, and clean the address up. */
export function tasteFromUrl() {
  try {
    const at = location.hash.indexOf(PARAM);
    if (at < 0) return null;
    const t = decode(location.hash.slice(at + PARAM.length).split('&')[0]);
    history.replaceState(null, '', location.pathname + location.search);
    return t;
  } catch { return null; }
}

const bare = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const ALIAS = { lawandordersvu: 'lawandorderspecialvictimsunit' };
const SERVICE = { 'Prime Video': 'Amazon Prime Video', 'Apple TV': 'Apple TV Plus', 'Disney+': 'Disney Plus',
                  'Paramount+': 'Paramount Plus', Peacock: 'Peacock Premium' };

/** The same thing from a taste file: { rated_shows:[{title, rating}], want_list, services }. */
export function fromFile(doc, catalogue) {
  if (!Array.isArray(doc?.rated_shows)) return null;
  // Several shows share a name. The one most people have rated is meant, not
  // this year's reboot of it.
  const mine = subscribedIds((doc.services || []).map(s => SERVICE[s] || s));
  const by = new Map();
  for (const s of catalogue) {
    const k = bare(s.name), old = by.get(k);
    const fame = x => Math.log10((ratingOf(x)?.votes ?? 0) + 10) + (x.weight ?? 0) / 100
      + (x.language === 'English' ? 1 : 0) + (homeOf(x, mine)?.mine ? 0.2 : 0);
    if (!old || fame(s) > fame(old)) by.set(k, s);
  }
  const missing = [];
  const find = title => {
    const k = bare(title), s = by.get(ALIAS[k] || k);
    if (!s) missing.push(title);
    return s?.tvmazeId;
  };
  const of = v => doc.rated_shows.filter(r => String(r.rating).toLowerCase() === v).map(r => find(r.title)).filter(Boolean);
  const taste = clean({ l: of('loved'), f: of('fine'), m: of('meh'),
    w: (doc.want_list || []).map(find).filter(Boolean),
    s: (doc.services || []).map(s => SERVICE[s] || s), n: doc.stated_nudges_included,
    en: doc.hard_filters?.english_audio_required, at: Date.parse(doc.created) || Date.now() });
  return taste && { taste, missing };
}
