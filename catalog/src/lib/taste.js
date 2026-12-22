/**
 * What each person likes, learned contrastively from what they keep and what
 * they throw away.
 *
 * THE MODEL, AND WHY IT CHANGED
 *
 * The first version summed weights: +3 per feature of a finished show, -3 per
 * feature of a hidden one. That breaks the moment swiping makes hiding cheap.
 * If you like four dramas and hide four dramas, an additive model lands near
 * zero by coincidence and treats "drama" as mildly irrelevant — but it cannot
 * tell that case apart from "drama has never come up". Worse, a feature on 40%
 * of television accumulates weight from sheer frequency.
 *
 * This is a Naive Bayes log-likelihood ratio instead:
 *
 *     score(f) = log( P(f | you liked it) / P(f | you rejected it) )
 *
 * It answers the right question, which is whether a feature DISTINGUISHES what
 * you keep from what you throw away, and it has the property the additive model
 * lacked: a feature that appears equally on both sides scores exactly zero, and
 * says so, because it genuinely tells us nothing about you.
 *
 * WHAT "YOU REJECTED IT" MEANS BEFORE YOU HAVE REJECTED ANYTHING
 *
 * The version before this one smoothed both sides with a flat Laplace constant.
 * On a profile with hides that is fine. On a profile with only likes, which is
 * every profile for its first week, it was catastrophic and silent: the hidden
 * side collapsed to exactly 0.5, so the model was asking "is this feature on
 * more than half of everything you like?" and marking down everything else.
 *
 * Measured, on someone who had loved six shows and hidden nothing: 16 of their
 * 22 features scored NEGATIVE, including three features of a show they had
 * explicitly told us they loved. Someone who loved Heartstopper came out with
 * queer stories at -3.02. The model was reading a stated love as a stated
 * dislike, and the feature it punished hardest was always the most specific
 * one, because catalogue rarity multiplied the magnitude of the error.
 *
 * The fix is to say what the missing side actually is. Before you have rejected
 * anything, the honest assumption is that you reject television at the rate
 * television exists: so the catalogue's own base rate becomes the prior on the
 * hidden side, mixed in with a fixed weight and washed out by real hides as
 * they arrive. With no hides that makes the score a lift against the catalogue
 * (you picked this 20x more often than television offers it). With many hides
 * it is the contrastive ratio it always was. There is no switch between the two
 * modes and no threshold: it is one formula that degrades correctly.
 *
 * Catalogue rarity is no longer a separate multiplier, because the lift already
 * contains it. Applying it twice was what turned a single sighting of a rare
 * network into the strongest opinion in the profile.
 *
 * Two refinements remain, both of which matter with swipe-rate data:
 *   • recency, because taste drifts and a swipe from March is not a swipe today
 *   • per-feature confidence, so one sighting cannot dominate
 */
import { regular } from './derive.js';
import { getRepresentation } from './representation.js';

/**
 * How strong a piece of evidence each action is.
 *
 * Swiping made hiding a flick of the thumb, so a hide is no longer the
 * considered act it was when it took two taps. It is still the clearest
 * negative available, but it is weighted below finishing something, which
 * takes hours.
 */
export const SIGNAL = {
  loved: 4,        // you told us outright
  finished: 3,     // you gave it your evenings
  saved: 1.6,      // you meant to
  liked: 1.6,      // swiped right
  started: 0.8,    // you at least pressed play
  hidden: 2.2,     // swiped left, or "not for me"
};

/** Taste drifts. A signal is worth half as much after two months. */
const HALF_LIFE_DAYS = 60;
const recency = (at, now) => {
  if (!at) return 1;
  const days = (now - at) / 86400000;
  return Math.pow(0.5, Math.max(0, days) / HALF_LIFE_DAYS);
};

export function runtimeBand(mins) {
  if (mins == null) return null;
  if (mins <= 20) return 'very short';
  if (mins <= 32) return 'half hour';
  if (mins <= 50) return 'hour-ish';
  return 'long';
}

export function eraBand(premiered) {
  const y = parseInt(String(premiered || '').slice(0, 4), 10);
  if (!y) return null;
  if (y >= 2022) return 'recent';
  if (y >= 2015) return '2015–2021';
  if (y >= 2005) return '2005–2014';
  return 'older';
}

/** The features a single show contributes. */
export function featuresOf(show) {
  const f = [];
  for (const g of show.genres || []) f.push(`genre:${g}`);
  const rb = runtimeBand(show.averageRuntime);
  if (rb) f.push(`length:${rb}`);
  const eb = eraBand(show.premiered);
  if (eb) f.push(`era:${eb}`);
  if (show.network) f.push(`network:${show.network}`);
  if (show.status?.key) f.push(`status:${show.status.key}`);
  if (show.language) f.push(`lang:${show.language}`);
  if (show.type && show.type !== 'Scripted') f.push(`kind:${show.type}`);
  const rep = getRepresentation(show.tvmazeId);
  if (rep?.queer) f.push('rep:queer');
  if (rep?.disability) f.push('rep:disability');
  return f;
}

/* ──────────────────────────────── what television looks like on average ── */

/**
 * The base rate of every feature across the whole catalogue.
 *
 * This is the reference the model measures a person against. Without it there
 * is nothing to compare a like TO, and "you like drama" is indistinguishable
 * from "a third of all television is drama". Rebuilt as the pool grows.
 */
let IDF = null;
let BASE = null;

export function buildBaseline(catalogue) {
  const df = new Map();
  for (const show of catalogue) for (const f of featuresOf(show)) df.set(f, (df.get(f) || 0) + 1);
  const N = catalogue.length || 1;
  const idf = new Map(), base = new Map();
  for (const [f, n] of df) {
    idf.set(f, Math.min(3.2, Math.max(0.25, Math.log(N / (1 + n)))));
    // Floored, because a feature the catalogue has never recorded would make
    // the lift infinite. One in ten thousand is the smallest rate we claim to
    // be able to measure with 81k shows.
    base.set(f, Math.max(1e-4, n / N));
  }
  IDF = idf;
  BASE = base;
  return { idf, base, catalogueSize: N };
}

export const idfOf = f => IDF?.get(f) ?? 1;
export const idfTable = () => IDF;

/**
 * How common this feature is across all of television, 0 to 1.
 *
 * The fallback of 0.02 is for a feature the baseline has never seen, which
 * happens when a profile carries a show the current pool does not. It is
 * deliberately unremarkable: an unknown feature should not read as a rare and
 * exciting one.
 */
export const baseRateOf = f => BASE?.get(f) ?? 0.02;

/* ──────────────────────────────────────────────────────── the profile ──── */

/**
 * How much of the catalogue's own shape to mix into each side, in the same
 * units as SIGNAL above. A loved show is 4 and a hide is 2.2.
 *
 * The hidden side gets the larger prior because it is the side that is usually
 * empty, and because a hide is a cheap flick of the thumb: it should take a few
 * of them to talk the model out of the assumption that you reject television at
 * the rate television exists.
 */
const PRIOR_LIKED = 4;
const PRIOR_HIDDEN = 6;

/**
 * The most a single feature is allowed to say, before confidence.
 *
 * e^3 is twenty to one. Past that the arithmetic is still meaningful but the
 * evidence is not: with six shows on file, "you pick this 20x more often than
 * television offers it" and "you pick it 500x more often" are the same
 * observation seen through a rarer feature, and letting the second outrank
 * everything is how one sighting of an obscure network became a person's
 * defining trait.
 */
const MAX_LIFT = 3;

/**
 * Build a taste profile from everything this person has done.
 *
 * @returns {{weights, evidence, counts, sampleSize, pos, neg, split}}
 */
export function buildTaste(profileView, showsByKey, now = Date.now()) {
  // Weighted feature counts, kept separately for liked and hidden so the ratio
  // can be taken. This separation IS the model.
  const likeF = new Map(), hideF = new Map();
  // How many SHOWS carry each feature, as opposed to how much weighted mass.
  // Confidence is a question about sightings, not about how hard you pressed:
  // one loved show carries the mass of two saves but it is still one show.
  const seenOn = new Map();
  const evidence = {}, against = {};
  let likeTotal = 0, hideTotal = 0;
  const counts = { loved: 0, finished: 0, saved: 0, liked: 0, started: 0, hidden: 0 };

  /**
   * ONE RECORD PER SHOW, and this is not a detail.
   *
   * Tapping "Love it" writes BOTH the watched sentinel and a loved save,
   * because it means two separate true things: you have seen it, and you liked
   * it. The three loops below then read the same show twice, so it went in
   * twice: two entries in the sample size, two sightings of every feature, and
   * the weighted mass of a loved show plus a finished one for a single
   * opinion. Everything downstream that asks "how many shows is this based
   * on" was being answered with roughly double.
   *
   * So the signals are collected first and the strongest one per show wins.
   */
  const RANK = { hidden: 5, loved: 4, finished: 3, saved: 2, liked: 2, started: 1 };
  const strongest = new Map();
  const claim = (key, show, signal, at) => {
    const prev = strongest.get(key);
    // A hide outranks everything: it is the most recent decisive thing said
    // about a show that is somehow filed in two places at once.
    if (prev && RANK[prev.signal] >= RANK[signal]) return;
    strongest.set(key, { show, signal, at });
  };

  const record = ({ show, signal, at }) => {
    const w = SIGNAL[signal] * recency(at, now);
    if (!(w > 0)) return;
    counts[signal]++;
    const positive = signal !== 'hidden';
    const bucket = positive ? likeF : hideF;
    if (positive) likeTotal += w; else hideTotal += w;
    for (const f of featuresOf(show)) {
      bucket.set(f, (bucket.get(f) || 0) + w);
      seenOn.set(f, (seenOn.get(f) || 0) + 1);
      const store = positive ? evidence : against;
      (store[f] ||= []);
      if (!store[f].includes(show.name)) store[f].push(show.name);
    }
  };

  for (const [key, watchedEps] of Object.entries(profileView.watched || {})) {
    const show = showsByKey.get(key);
    if (!show) continue;
    const at = Math.max(...Object.values(watchedEps).filter(Number.isFinite), 0) || null;
    // "__all" means the person told us they have seen the whole thing. That is
    // a first-class signal and does not need the episode list to be loaded.
    if (watchedEps.__all) { claim(key, show, 'finished', watchedEps.__all); continue; }
    const eps = regular(show.episodes);
    const done = Object.keys(watchedEps).length;
    if (!done) continue;
    if (!eps.length) { claim(key, show, 'started', at); continue; }
    claim(key, show, done / eps.length >= 0.9 ? 'finished' : 'started', at);
  }
  for (const [key, meta] of Object.entries(profileView.saved || {})) {
    const show = showsByKey.get(key);
    if (!show) continue;
    // "I loved this" is the clearest thing anyone can tell a recommender, and
    // it is worth more than a save or a swipe.
    claim(key, show, meta?.loved ? 'loved' : meta?.viaSwipe ? 'liked' : 'saved', meta?.addedAt);
  }
  // Watched it and it was meh: a clearer no than swiping a poster away.
  for (const [key, r] of Object.entries(profileView.rated || {})) {
    const show = showsByKey.get(key);
    if (show && r?.v === 'meh') claim(key, show, 'hidden', r.addedAt);
  }
  for (const [key, at] of Object.entries(profileView.notForMe || {})) {
    const show = showsByKey.get(key);
    if (show) claim(key, show, 'hidden', typeof at === 'number' ? at : null);
  }
  for (const signal of strongest.values()) record(signal);

  // The same opinions, one per show, for lib/brain.js to measure distance from.
  const signals = [...strongest.values()].map(({ show, signal, at }) => ({
    show, w: (signal === 'hidden' ? -1 : 1) * SIGNAL[signal] * Math.max(0.35, recency(at, now)),
  }));

  const weights = {};
  const seen = new Set([...likeF.keys(), ...hideF.keys()]);
  for (const f of seen) {
    const l = likeF.get(f) || 0;
    const h = hideF.get(f) || 0;
    const base = baseRateOf(f);

    // P(feature | liked) over P(feature | rejected), both smoothed toward the
    // catalogue rather than toward a flat constant. This one substitution is
    // the whole fix: with no hides the denominator is the base rate, so the
    // score reads "you pick this N times more often than television offers
    // it"; as hides arrive they wash the prior out and it becomes the
    // contrastive ratio again. Nothing branches on which case we are in.
    const pLike = (l + PRIOR_LIKED * base) / (likeTotal + PRIOR_LIKED);
    const pHide = (h + PRIOR_HIDDEN * base) / (hideTotal + PRIOR_HIDDEN);
    const lift = Math.max(-MAX_LIFT, Math.min(MAX_LIFT, Math.log(pLike / pHide)));

    // One sighting is a hint, several are a pattern. n/(n+2) rather than a
    // hard threshold so a second sighting is a real step up (0.33 to 0.50) and
    // a tenth is barely one, which is the shape of actually learning something.
    const n = seenOn.get(f) || 0;
    const support = n / (n + 2);

    weights[f] = lift * support * 1.8;
  }

  // Said out loud in Settings. Not discounted for being common, and not
  // subject to the like/hide ratio, because you asserted it directly.
  for (const [feature, on] of Object.entries(profileView.taste?.explicit || {})) {
    if (!on) continue;
    weights[feature] = (weights[feature] || 0) + 2.4;
    (evidence[feature] ||= []).push('you set this yourself');
  }

  const sampleSize = counts.loved + counts.finished + counts.saved + counts.liked +
                     counts.started + counts.hidden;
  return {
    weights, evidence, against, counts, sampleSize, signals,
    // How many shows each feature was actually seen on. The weights already
    // discount a single sighting, but some callers need to make a stronger
    // claim than a personal lean and have to be able to ask.
    seenOn: Object.fromEntries(seenOn),
    pos: likeTotal, neg: hideTotal,
    // Whether there is enough of BOTH to contrast. All likes and no hides is
    // a much weaker profile than an even split, and the UI should say so.
    split: Math.min(likeTotal, hideTotal) / Math.max(1, likeTotal + hideTotal),
  };
}

/**
 * Score a candidate. Returns matched and opposing features with the shows
 * behind them, never a bare number.
 */
export function scoreShow(show, taste) {
  if (!taste || taste.sampleSize === 0) {
    return { score: 0, matched: [], against: [], confidence: 'none', reason: null, because: [] };
  }
  const matched = [], opposed = [];
  let score = 0;

  for (const f of featuresOf(show)) {
    const w = taste.weights[f];
    if (!w || Math.abs(w) < 0.05) continue;
    score += w;
    (w > 0 ? matched : opposed).push({
      feature: f, weight: w,
      from: (w > 0 ? taste.evidence[f] : taste.against[f]) || [],
    });
  }
  matched.sort((a, b) => b.weight - a.weight);
  opposed.sort((a, b) => a.weight - b.weight);

  const confidence = taste.sampleSize >= 12 && taste.split > 0.15 ? 'good'
                   : taste.sampleSize >= 5 ? 'thin'
                   : 'guessing';

  const because = [...new Set(matched.slice(0, 3).flatMap(m => m.from))].slice(0, 3);
  return {
    score, matched, against: opposed, confidence, because,
    reason: phrase(matched, opposed, because),
  };
}

export function prettyFeature(feature) {
  const [kind, ...rest] = feature.split(':');
  const val = rest.join(':');
  if (kind === 'genre')   return val.toLowerCase();
  if (kind === 'length')  return `${val} episodes`;
  if (kind === 'era')     return val === 'recent' ? 'recent' : `from ${val}`;
  if (kind === 'network') return `on ${val}`;
  if (kind === 'status')  return val === 'ended' ? 'finished' : val;
  if (kind === 'lang')    return `in ${val}`;
  if (kind === 'kind')    return val.toLowerCase();
  if (kind === 'rep')     return val === 'queer' ? 'queer stories' : 'disability representation';
  return val;
}

function phrase(matched, opposed, because) {
  if (!matched.length) {
    if (opposed.length) {
      const names = opposed[0].from.slice(0, 2);
      return `Close to ${prettyFeature(opposed[0].feature)}, which you have passed on` +
             (names.length ? `, ${names.join(' and ')}` : '');
    }
    return null;
  }
  // Name something worth naming. Sorted by weight alone, the second slot was
  // almost always "in English", which is true, carries a real positive weight,
  // and tells the reader nothing: every reason on screen ended with the same
  // two words. Distinctive features go first and the rest only fill a gap.
  const notable = matched.filter(m => idfOf(m.feature) >= 1);
  const named = [...notable, ...matched.filter(m => !notable.includes(m))].slice(0, 2);
  const top = named.map(m => prettyFeature(m.feature));
  let s = top.join(' and ');
  const names = because.filter(b => b !== 'you set this yourself');
  if (names.length) s += `, like ${names.slice(0, 2).join(' and ')}`;
  else if (because.length) s += ', you asked for these';
  if (opposed.length && opposed[0].weight < -0.4) {
    s += `, though you have passed on ${prettyFeature(opposed[0].feature)}`;
  }
  return s;
}

/**
 * What the model currently believes, for the Settings panel. Being able to
 * read your own profile — and see what it has decided it does NOT know — is
 * the difference between a recommender you can correct and one you cannot.
 */
export function explainTaste(taste, limit = 6) {
  const rows = Object.entries(taste.weights || {})
    .filter(([, w]) => Math.abs(w) >= 0.2)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  return {
    likes: rows.filter(([, w]) => w > 0).slice(0, limit)
      .map(([f, w]) => ({ feature: f, label: prettyFeature(f), weight: +w.toFixed(2),
                          from: (taste.evidence[f] || []).slice(0, 3) })),
    dislikes: rows.filter(([, w]) => w < 0).slice(0, limit)
      .map(([f, w]) => ({ feature: f, label: prettyFeature(f), weight: +w.toFixed(2),
                          from: (taste.against[f] || []).slice(0, 3) })),
    // Features it has seen on both sides, which is a real finding worth saying.
    neutral: Object.keys(taste.evidence || {})
      .filter(f => (taste.against?.[f]?.length) && Math.abs(taste.weights[f] || 0) < 0.2)
      .slice(0, 4).map(f => ({ feature: f, label: prettyFeature(f) })),
  };
}
