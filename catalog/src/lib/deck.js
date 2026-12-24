/**
 * The next few cards, kept on this phone, so opening the app shows one at once.
 *
 * Working out the order means loading 82,000 shows and two models, which is
 * many seconds on a phone. The cards you had not reached yet are still good
 * ones, so they go up straight away and the fresh order is dealt in behind them.
 */
const KEY = 'tonight:next';
const DAYS = 4 * 864e5;
const FIELDS = ['key', 'tvmazeId', 'name', 'genres', 'rating', 'averageRuntime', 'premiered', 'ended',
  'status', 'rawStatus', 'weight', 'network', 'type', 'language', 'poster', 'backdrop', 'imdbId',
  'airing', 'summary', 'isWeb', '_why'];
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

export function remember(who, shows) {
  const all = read();
  all[who] = { at: Date.now(), shows: shows.map(s => Object.fromEntries(FIELDS.map(f => [f, s[f]]))) };
  const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 3);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep))); } catch { /* full or blocked */ }
}
export function recall(who) {
  const d = read()[who];
  return d && Date.now() - d.at < DAYS ? d.shows.map(s => ({ ...s, episodes: null })) : [];
}
