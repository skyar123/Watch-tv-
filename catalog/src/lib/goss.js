/**
 * The Goss, for television. The same idea as the one in the PS5 catalog:
 * short bursts of five kinds, ordered by what this reader opens, each able to
 * say why it is there, and no single voice allowed to fill the screen.
 *
 * Everything here is plain data in and out, so the server and the tests use
 * the same rules the screen does.
 */

/* ---- what sort of thing is it ---- */

const BEEF = /\b(backlash|controvers\w+|apologi[sz]\w*|slam(?:s|med)|criticis\w+|criticiz\w+|(?:fires?|hits?|claps?) back|call(?:s|ed) out|feud\w*|beef|lawsuit|sues?|suing|layoffs?|laid off|walkout|strike|allegation\w*|alleged\w*|accus\w+|steps? down|stepped down|ousted|exit(?:s|ed|ing)?|leav(?:es|ing)|replaced|recast\w*|leaked|fired|quits?|boycott|petition|shut(?:s|ting)? down|cancel\w*|cancellation|ax(?:es|ed)|scrap(?:s|ped)|delay(?:s|ed)|postpon\w+|pulled from)\b/i;
const TRAILER = /\b(trailer|teaser|first look|sneak peek|first images?|release date|premiere dates?|sets? (?:[\w.']+ ){0,3}(?:premiere|return|release))\b/i;
const REVIEW = /\b((?<!peer[\s-])reviews?|recaps?|rotten tomatoes|metacritic|verdict|best (?:tv )?(?:shows|series|episodes)|ranked|power rankings)\b/i;

/**
 * Is it about television at all? Queer outlets cover courts and legislatures
 * and critics post about their dogs, so both have to pass this before they
 * count as TV talk.
 */
const TV = /\b(tv|television|episodes?|seasons? (?:\d+|one|two|three|four|five|six|seven|finale|premiere)|(?:first|second|third|final|new|next|last|this) season|finales?|premieres?|series|miniseries|sitcom|showrunners?|spin-?off|reboot|recaps?|renew(?:s|ed|al)|emmys?|streaming|streamer|netflix|hulu|hbo|apple tv|prime video|peacock|paramount\+|disney\+|bbc|amc|showtime|starz|drag race|reality (?:show|star)|talk show|soap opera|(?:tv|the|this|that|a|new|best|your|favou?rite) shows?)\b/i;
const NOT_TV = /\b(nfl|nba|mlb|nhl|ufc|lakers|super bowl|world series|tour dates?|video game|box office|fashion show|art show)\b/i;
const PROMO = /(#ad\b|\bsponsored\b|\bgiveaway\b|\buse code\b|\bon sale\b|\bcoupon\b|\bpromo code\b|\bgift guide\b|\bdeals?\b.*\b(amazon|prime day)\b)/i;

export const offAir = text => NOT_TV.test(text);
export const isTV = text => TV.test(text) && !offAir(text);
/** Says it gives the plot away. The card keeps the headline and drops the rest. */
export const spoils = b => /\bspoiler|ending explained/i.test(`${b.title} ${b.summary || ''}`);
export const isPromo = text => PROMO.test(text);

/** TV only: a court case with no show in it is news, not beef. */
export function classify(text, tv = true) {
  if (tv && BEEF.test(text)) return 'beef';
  if (tv && TRAILER.test(text)) return 'trailer';
  if (tv && REVIEW.test(text)) return 'review';
  return 'buzz';
}

export const KIND_ORDER = ['beef', 'trailer', 'review', 'pod', 'buzz'];

/** A round of each kind in turn, so scrolling never gives eighteen of one. */
export function interleave(rows) {
  const queues = KIND_ORDER.map(k => rows.filter(r => r.kind === k));
  const out = [];
  while (queues.some(q => q.length)) for (const q of queues) if (q.length) out.push(q.shift());
  return out;
}

export function youTubeId(link) {
  return /(?:[?&]v=|youtu\.be\/|\/shorts\/|\/embed\/)([\w-]{11})(?![\w-])/.exec(link || '')?.[1] || null;
}

/* ---- one event, several outlets ---- */

const STOP = new Set(`a an the and or but of to in on at by for with from as into over under is are was
were be been has have had do does did will would can could should may might it its this that these those
there here i you he she we they them his her their our your my me us not no yes if so than then when what
why how who which while after before about up down out off again more most all every both each other own
same too very just now new only also says say said gets get got goes going makes make made one two three
first next last best top good big season series show shows episode episodes finale premiere trailer teaser
review recap interview exclusive news watch tv streaming star stars netflix hulu hbo max apple prime video
peacock disney paramount returns return date release sets hollywood director actor film movie christmas
holiday`.split(/\s+/));
const stem = w => (w.length > 6 && w.endsWith('ing') ? w.slice(0, -3)
  : w.length > 5 && w.endsWith('ed') ? w.slice(0, -2)
  : w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
export const evidence = title => String(title || '').toLowerCase().replace(/[‘’']s\b/g, '').replace(/[‘’']/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
  .filter(w => w.length > 2 && !STOP.has(w) && !/^\d+(st|nd|rd|th)?$/.test(w)).map(stem);

/** The stretches of shared words, in the order one headline says them. */
const runs = (words, shared) => words.map(w => (shared.has(w) ? w : '|')).join(' ')
  .split('|').map(s => s.trim()).filter(Boolean);

/**
 * Marks press stories that are the same event.
 *
 * A wrong merge hides a story, so it asks for a lot: rare words in common,
 * within two and a half days, from different outlets, and not merely the
 * name of one show said the same way in both.
 */
export function tagStories(rows) {
  const docs = rows.map(r => evidence(r.title));
  const seen = new Map();
  for (const d of docs) for (const w of new Set(d)) seen.set(w, (seen.get(w) || 0) + 1);
  const n = Math.max(rows.length, 1), rarest = Math.max(Math.log(n / 2), 1e-4);
  const weight = w => Math.log(n / (1 + seen.get(w))) / rarest;
  const parent = rows.map((_, i) => i);
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let a = 0; a < rows.length; a++) {
    for (let b = a + 1; b < rows.length; b++) {
      if (rows[a].source === rows[b].source || find(a) === find(b)) continue;
      if (Math.abs((rows[a].at || 0) - (rows[b].at || 0)) > 60 * 3600e3) continue;
      const other = new Set(docs[b]);
      const shared = new Set(docs[a].filter(w => other.has(w)));
      if (shared.size < 2) continue;
      if ([...shared].reduce((t, w) => t + weight(w), 0) < 2) continue;
      const l = runs(docs[a], shared), r = runs(docs[b], shared);
      if (l.length === 1 && r.length === 1 && l[0] === r[0]) continue;
      parent[find(a)] = find(b);
    }
  }
  const piles = new Map();
  rows.forEach((_, i) => { const k = find(i); piles.set(k, [...(piles.get(k) || []), i]); });
  const out = rows.map(r => ({ ...r }));
  for (const pile of piles.values()) {
    if (pile.length < 2) continue;
    const story = rows[[...pile].sort((a, b) => (rows[a].at || 0) - (rows[b].at || 0))[0]].link;
    for (const i of pile) { out[i].story = story; out[i].coverage = pile.length; }
  }
  return out;
}

/** Folds a pile into the first of its members on screen. Done after filtering. */
export function foldStories(rows) {
  const cards = [], at = new Map();
  for (const r of rows) {
    if (r.story && at.has(r.story)) { cards[at.get(r.story)].also.push(r); continue; }
    if (r.story) at.set(r.story, cards.length);
    cards.push({ ...r, also: [] });
  }
  return cards;
}

/* ---- the order ---- */

/** Who said it, at the grain a reader would name. */
export const voiceOf = b => (b?.channel === 'bluesky' ? (b.author ? `bluesky:${b.author}` : null)
  : b?.source ? `${b.channel || 'press'}:${b.source}` : null);
export const voiceName = b => (b?.channel === 'bluesky' ? b.authorName || b.author : b?.source) || null;

/** What you have said about a show, and what news of it is worth. */
export const INTEREST = { saved: 3, loved: 2.4, fine: 1, meh: -1.6, hidden: -2.6 };
const WHY = { saved: 'is on your list', loved: 'is one you loved', fine: 'is one you have seen' };
const KIND_WORDS = { beef: 'beef', trailer: 'trailers', review: 'reviews', pod: 'podcasts', buzz: 'chatter' };
export const VOICE_WEIGHT = 2, KIND_WEIGHT = 1.2, READ_PENALTY = 3, OFF_TOPIC = 2, PER_VOICE = 2;

/** 0 to 1 per voice, measured against the favourite; the root stops one binge ruling for weeks. */
export function affinityFrom(opens = {}) {
  const rows = Object.entries(opens).filter(([, n]) => n > 0);
  const most = Math.max(1, ...rows.map(([, n]) => n));
  return new Map(rows.map(([k, n]) => [k, Math.sqrt(n / most)]));
}

export const freshness = (at, now = Date.now()) => (at ? 2 / (1 + Math.max(0, now - at) / 864e5 / 1.5) : 0);

export function scoreBurst(b, { now = Date.now(), voices = new Map(), kinds = new Map(), read = new Set(),
  interestIn = () => null } = {}) {
  const interest = interestIn(b);
  const voice = (voices.get(voiceOf(b)) || 0) * VOICE_WEIGHT;
  const kind = (kinds.get(b.kind) || 0) * KIND_WEIGHT;
  const score = (interest ? INTEREST[interest.is] || 0 : 0) + voice + kind + freshness(b.at, now)
    + Math.min(1, ((b.coverage || 1) - 1) * 0.4)
    - (read.has(b.link) ? READ_PENALTY : 0) - (b.tv === false ? OFF_TOPIC : 0);
  return { score, interest, voice, kind };
}

/** One short line, or nothing. "Because it is recent" on every card is noise. */
export function reasonFor(b, p) {
  if (p.interest && WHY[p.interest.is]) return `${p.interest.name} ${WHY[p.interest.is]}`;
  if (p.voice >= VOICE_WEIGHT / 2 && voiceName(b)) return `You open ${voiceName(b)} a lot`;
  if (p.kind >= KIND_WEIGHT * 0.6) return `You open a lot of ${KIND_WORDS[b.kind]}`;
  return null;
}

/** For you: scored, then no voice gets more than two before everyone has had a turn. */
export function rankForYou(rows, ctx = {}) {
  const muted = ctx.muted || new Set();
  const scored = rows.filter(b => !muted.has(voiceOf(b))).map(b => ({ b, p: scoreBurst(b, ctx) }))
    .sort((x, y) => y.p.score - x.p.score || (y.b.at || 0) - (x.b.at || 0));
  const used = new Map(), first = [], held = [];
  for (const row of scored) {
    const v = voiceOf(row.b), n = used.get(v) || 0;
    used.set(v, n + 1);
    (n < PER_VOICE ? first : held).push(row);
  }
  return mixKinds([...first, ...held].map(({ b, p }) => ({ ...b, reason: reasonFor(b, p) })));
}

/** Never three of a kind running while something else is near. Most of any day is chatter. */
function mixKinds(rows) {
  const left = [...rows], out = [];
  while (left.length) {
    const [a, b] = out.slice(-2);
    const i = a && a.kind === b?.kind ? left.slice(0, 60).findIndex(r => r.kind !== a.kind) : 0;
    out.push(...left.splice(Math.max(0, i), 1));
  }
  return out;
}

/**
 * Top: the loudest of each channel in turn. Likes on a post and the number of
 * outlets on a headline are not the same unit, so they never compete directly.
 * Two days old costs places.
 */
export function rankTop(rows, now = Date.now()) {
  const lanes = new Map();
  for (const b of rows) lanes.set(b.channel, [...(lanes.get(b.channel) || []), b]);
  const placed = [];
  for (const lane of lanes.values()) {
    lane.sort((a, b) => (b.tv !== false) - (a.tv !== false) || (b.coverage || 1) - (a.coverage || 1)
      || (b.heat || 0) - (a.heat || 0) || (b.at || 0) - (a.at || 0))
      .forEach((b, i) => placed.push([i + Math.floor(Math.max(0, now - (b.at || 0)) / (2 * 864e5)) * 4, b]));
  }
  return placed.sort((a, b) => a[0] - b[0] || (b[1].at || 0) - (a[1].at || 0)).map(x => x[1]);
}

export const rankLatest = rows => [...rows].sort((a, b) => (b.at || 0) - (a.at || 0));
