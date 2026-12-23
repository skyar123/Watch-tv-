import { tagsOf } from './tags.js';

/**
 * What sort of evening a show is, in one of a dozen plain shelves.
 *
 * Genres do not say it: "Drama, Comedy" is on Heartstopper and on Barry. The
 * tags do, so they decide, and genres stand in for shows that have none. Every
 * show goes on exactly one shelf, the first that fits, because a list where
 * things appear three times is not sorted.
 */
export const SHELVES = [
  { id: 'real', name: 'Real life', emoji: '🎥', blurb: 'Documentaries and reality' },
  { id: 'animated', name: 'Animated', emoji: '🎨', blurb: 'Drawn, for grown-ups or everyone' },
  { id: 'worlds', name: 'Other worlds', emoji: '🪐', blurb: 'Sci-fi, fantasy and the supernatural' },
  { id: 'hospital', name: 'Hospital shows', emoji: '🩺', blurb: 'Doctors, nurses, long shifts' },
  { id: 'crime', name: 'Crime and thrillers', emoji: '🔎', blurb: 'Tense, with something to solve or survive' },
  { id: 'love', name: 'Love stories', emoji: '💞', blurb: 'The relationship is the point' },
  { id: 'warm', name: 'Warm and funny', emoji: '☕', blurb: 'Laughs, and people being decent' },
  { id: 'edge', name: 'Funny with an edge', emoji: '🗡️', blurb: 'Comedy that goes somewhere darker' },
  { id: 'funny', name: 'Just funny', emoji: '😂', blurb: 'Easy to put on, nothing heavy' },
  { id: 'heavy', name: 'Heavy drama', emoji: '🌑', blurb: 'Very good, not for a tired night' },
  { id: 'heart', name: 'Big-hearted drama', emoji: '💧', blurb: 'Feelings, families, possibly tears' },
  { id: 'drama', name: 'Drama', emoji: '🎭', blurb: 'A story to settle into' },
];

export function shelfOf(show) {
  const g = new Set(show.genres || []);
  const t = new Set(tagsOf(show)?.tags || []);
  const known = t.size > 0;
  const funny = known ? t.has('comedy') || t.has('broad_comedy') : g.has('Comedy');
  const kind = t.has('warm') || t.has('feelings');
  const grim = t.has('dark') || t.has('cynical') || t.has('gore');
  const pick = () => {
    if (/Documentary|Reality|Talk Show|Game Show|News|Variety/.test(show.type || '')) return 'real';
    if (show.type === 'Animation') return 'animated';
    if (!(funny && t.has('warm')) && ['Science-Fiction', 'Fantasy', 'Supernatural', 'Horror'].some(x => g.has(x))) return 'worlds';
    if (t.has('medical') || g.has('Medical')) return 'hospital';
    if (!(funny && kind) && (t.has('legal_crime') || t.has('spy_action')
      || ['Crime', 'Thriller', 'Mystery', 'Espionage', 'Legal'].some(x => g.has(x)))) return 'crime';
    if (g.has('Romance') && !t.has('broad_comedy') && !t.has('ensemble') && (kind || !known)) return 'love';
    if (funny) return grim && !t.has('warm') ? 'edge' : kind ? 'warm' : 'funny';
    if (grim) return 'heavy';
    return kind ? 'heart' : 'drama';
  };
  const id = pick();
  return SHELVES.find(s => s.id === id);
}

/** Shows grouped onto shelves, in shelf order, empty ones left out. */
export function shelve(shows) {
  const by = new Map();
  for (const s of shows) { const k = shelfOf(s).id; by.set(k, [...(by.get(k) || []), s]); }
  return SHELVES.filter(s => by.has(s.id)).map(s => ({ ...s, shows: by.get(s.id) }));
}
