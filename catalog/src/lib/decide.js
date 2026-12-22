/**
 * Deciding, as opposed to recommending.
 *
 * A ranked list is a homework assignment. At nine at night the problem is not
 * that you lack options, it is that you cannot rate twenty of them against a
 * mood you have not put into words. But anyone can say which of TWO things they
 * would rather watch, and each answer says more than a tap on a genre, because
 * it is about tonight.
 *
 * So: start from what is known about you, ask the single most useful either/or
 * question, update everything, and stop as soon as one show is clearly ahead.
 *
 * THE MODEL is a Gaussian process over the shortlist. Every show starts with an
 * expected score (its rank for you) and an uncertainty, and shows that sit near
 * each other on the map of television (lib/brain.js) are correlated. That
 * correlation is the point: picking Fleabag over Chernobyl does not only move
 * those two, it lifts everything like Fleabag and lowers everything like
 * Chernobyl, in proportion to how alike they are. Six taps can therefore sort
 * sixty shows. With an answer, the update is exact and closed-form, a rank-one
 * step, so it is instant on a phone.
 */
import { similarity, moodOf } from './brain.js';
import { featuresOf } from './taste.js';
import { getRepresentation } from './representation.js';
import { ratingOf } from './votes.js';
import { homeOf } from './services.js';
import { estimateHours, ageOf } from './rank.js';
import { isFinished } from './derive.js';

/** Tonight's mood is allowed to move a show about this far from its rank. */
const SPREAD = 1.15;
/** How much of that is shared with similar shows, against its own business. */
const SHARED = 0.86;
/** How noisy one answer is. People are not consistent, and it is 9pm. */
const NOISE = 0.55;
/** What "I would rather this one" is taken to be worth. */
const MARGIN = 1.0;

export const MAX_ROUNDS = 7;
const MIN_ROUNDS = 3;

/** Similarity from labels, for a show that is not on the map. */
function labelSim(a, b) {
  const A = new Set(featuresOf(a)), C = featuresOf(b);
  const hit = C.filter(f => A.has(f)).length;
  return hit / Math.sqrt((A.size || 1) * (C.length || 1)) * 0.6;
}

const simOf = (a, b) => similarity(a, b) ?? labelSim(a, b);

/**
 * @param entries [{ show, prior }] best first; prior in any units
 */
export function startDecision(entries, { size = 60 } = {}) {
  const pool = entries.slice(0, size);
  const n = pool.length;
  const ps = pool.map(e => e.prior);
  const avg = ps.reduce((a, b) => a + b, 0) / (n || 1);
  const sd = Math.sqrt(ps.reduce((a, b) => a + (b - avg) ** 2, 0) / (n || 1)) || 1;
  // Rank for you, in units of its own spread and kept modest: a prior that is
  // too sure of itself makes the questions decoration.
  const mean = ps.map(p => Math.max(-1.2, Math.min(1.6, 0.3 * (p - avg) / sd)));
  const cov = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      // Sharpened: 0.9 alike should mean almost the same show, 0.3 nearly
      // nothing. The exponential keeps the matrix a valid covariance.
      const s = i === j ? 1 : Math.exp(-2.2 * (1 - simOf(pool[i].show, pool[j].show)));
      cov[i][j] = cov[j][i] = SPREAD ** 2 * (i === j ? 1 : SHARED * s);
    }
  }
  return { pool, mean, cov, rounds: 0, asked: [], out: new Set(), log: [] };
}

/** One linear observation: sum(h_i * f_i) = y, with variance r. Returns new state. */
function observe(st, h, y, r) {
  const n = st.mean.length, idx = Object.keys(h).map(Number);
  const Ph = new Float64Array(n);
  for (let i = 0; i < n; i++) for (const j of idx) Ph[i] += st.cov[i][j] * h[j];
  let S = r, m = 0;
  for (const j of idx) { S += h[j] * Ph[j]; m += h[j] * st.mean[j]; }
  // Label-only shows can leave the matrix a hair off valid; never divide by it.
  S = Math.max(S, r);
  const mean = st.mean.slice(), cov = st.cov.map(row => row.slice());
  const e = (y - m) / S;
  for (let i = 0; i < n; i++) {
    mean[i] += Ph[i] * e;
    for (let j = 0; j < n; j++) cov[i][j] -= Ph[i] * Ph[j] / S;
  }
  return { ...st, mean, cov };
}

const alive = st => st.mean.map((_, i) => i).filter(i => !st.out.has(i));
const byMean = st => alive(st).sort((a, b) => st.mean[b] - st.mean[a]);

/** Standard normal distribution function, good to four decimals. */
function phi(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const p = 0.3989423 * Math.exp(-z * z / 2) * t *
    (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}
const sdDiff = (st, i, j) =>
  Math.sqrt(Math.max(1e-9, st.cov[i][i] + st.cov[j][j] - 2 * st.cov[i][j]));

/** How many shows could still realistically win. The number on the screen. */
export function stillIn(st) {
  const order = byMean(st);
  const top = order[0];
  if (top === undefined) return 0;
  return order.filter(i => i === top ||
    phi((st.mean[i] - st.mean[top]) / sdDiff(st, i, top)) > 0.16).length;
}

/**
 * The next question: the two shows whose comparison would teach the most.
 *
 * Both have to be plausible winners, since a question about a show that has
 * already lost is a wasted tap, and they have to be different, since asking
 * someone to choose between two near-identical thrillers says nothing. That is
 * the expected movement in the lead: a wide, uncertain gap with a close score.
 */
export function nextPair(st) {
  const order = byMean(st);
  if (order.length < 2) return null;
  const short = order.slice(0, 16);
  const fresh = i => !st.asked.includes(i);
  let best = null;
  for (let a = 0; a < short.length; a++) {
    for (let b = a + 1; b < short.length; b++) {
      const i = short[a], j = short[b];
      const sd = sdDiff(st, i, j), z = (st.mean[i] - st.mean[j]) / sd;
      let v = sd * Math.exp(-z * z / 2);
      // The same poster twice in a row feels like it did not listen.
      if (!fresh(i)) v *= 0.55;
      if (!fresh(j)) v *= 0.55;
      v *= 1 - 0.012 * (a + b);
      if (!best || v > best.v) best = { v, i, j };
    }
  }
  return best && { a: st.pool[best.i].show, b: st.pool[best.j].show, i: best.i, j: best.j };
}

const step = (st, i, j, what) => ({
  ...st, rounds: st.rounds + 1, asked: [...st.asked, i, j], log: [...st.log, { ...what, i, j }],
});

export function choose(st, pair, winner) {
  const [w, l] = winner === 'a' ? [pair.i, pair.j] : [pair.j, pair.i];
  return step(observe(st, { [w]: 1, [l]: -1 }, MARGIN, NOISE ** 2), w, l, { kind: 'pick' });
}

/** Neither appeals: a no to both, and by correlation to things like them. */
export function neither(st, pair) {
  const avg = st.mean.reduce((a, b) => a + b, 0) / st.mean.length;
  let next = observe(st, { [pair.i]: 1 }, avg - 1.1, NOISE ** 2);
  next = observe(next, { [pair.j]: 1 }, avg - 1.1, NOISE ** 2);
  return { ...step(next, pair.i, pair.j, { kind: 'neither' }),
           out: new Set([...next.out, pair.i, pair.j]) };
}

/** Out of the running without saying anything about shows like it. */
export function drop(st, key) {
  const i = st.pool.findIndex(e => e.show.key === key);
  return i < 0 ? st : { ...st, out: new Set([...st.out, i]) };
}

/** "Not that, it is too dark": rule out everything a complaint describes. */
export function dropWhere(st, test) {
  const out = new Set(st.out);
  st.pool.forEach((e, i) => { if (test(e.show)) out.add(i); });
  // A complaint that rules out everything has stopped being useful.
  return out.size >= st.pool.length ? st : { ...st, out };
}

/** "Not feeling it": lowers this one and whatever is close to it. */
export function dislikeTonight(st, key) {
  const i = st.pool.findIndex(e => e.show.key === key);
  if (i < 0) return st;
  const avg = st.mean.reduce((a, b) => a + b, 0) / st.mean.length;
  const next = observe(st, { [i]: 1 }, avg - 0.8, NOISE ** 2);
  return { ...next, out: new Set([...next.out, i]) };
}

/** Enough? Either one show is clearly ahead, or more taps are not worth it. */
export function settled(st) {
  if (st.rounds >= MAX_ROUNDS || alive(st).length < 3) return true;
  if (st.rounds < MIN_ROUNDS) return false;
  const [x, y] = byMean(st);
  return phi((st.mean[x] - st.mean[y]) / sdDiff(st, x, y)) > 0.74 || stillIn(st) <= 3;
}

/**
 * The answer, and two honest alternatives that are actually different from it:
 * the next best thing, and the best thing that is nothing like the winner.
 */
export function verdict(st) {
  const order = byMean(st);
  if (!order.length) return null;
  const [win] = order;
  const at = i => st.pool[i];
  const second = order[1];
  const wild = order.slice(2, 25).find(i =>
    simOf(at(i).show, at(win).show) < 0.35 && simOf(at(i).show, at(second).show) < 0.6);
  return {
    winner: at(win), runnerUp: second === undefined ? null : at(second),
    wildcard: wild === undefined ? (order[2] === undefined ? null : at(order[2])) : at(wild),
    // The shows you picked on the way that this one most resembles.
    like: [...new Set(st.log.filter(l => l.kind === 'pick' && l.i !== win).map(l => l.i))]
      .map(i => ({ show: at(i).show, sim: simOf(at(i).show, at(win).show) }))
      .filter(x => x.sim > 0.3).sort((a, b) => b.sim - a.sim).slice(0, 2).map(x => x.show),
    rounds: st.rounds, from: st.pool.length,
  };
}

/**
 * Two people, one screen. Each keeps their own board and answers their own
 * questions; the pick is the show the LESS keen of the two likes most, since
 * one of you being bored is how evenings go wrong.
 */
export function blend(states) {
  if (states.length === 1) return states[0];
  const n = states[0].mean.length;
  const mean = Array.from({ length: n }, (_, i) => {
    const v = states.map(s => s.mean[i]);
    return Math.min(...v) * 0.7 + (v.reduce((a, b) => a + b, 0) / v.length) * 0.3;
  });
  const cov = states[0].cov.map((row, i) => row.map((_, j) =>
    states.reduce((a, s) => a + s.cov[i][j], 0) / states.length));
  return { ...states[0], mean, cov,
    rounds: states.reduce((a, s) => a + s.rounds, 0),
    asked: states.flatMap(s => s.asked), log: states.flatMap(s => s.log),
    out: new Set(states.flatMap(s => [...s.out])) };
}

/* ───────────────────────────────────────────────── what kind of night ─── */

/**
 * Feelings, read off the map rather than off genre labels: each is how strongly
 * a synopsis reads as that feeling, ranked against all of television. "Drama"
 * is not a mood; "will this wreck me" is.
 */
export const FEELS = [
  { id: 'cozy',     label: 'Cozy',            emoji: '🫖',
    any: ['Comedy', 'Family', 'Romance', 'Food', 'Nature', 'Travel', 'DIY', 'Children', 'Music'],
    not: ['Horror', 'War', 'Crime', 'Thriller', 'Espionage'] },
  { id: 'funny',    label: 'Funny',           emoji: '😂', any: ['Comedy'] },
  { id: 'gripping', label: 'Gripping',        emoji: '🫣', any: ['Thriller', 'Crime', 'Mystery', 'Action', 'Espionage', 'Horror'] },
  { id: 'moving',   label: 'Moving',          emoji: '🥹', any: ['Drama', 'Romance', 'Family', 'Medical'] },
  { id: 'weird',    label: 'Strange',         emoji: '🌀', any: ['Science-Fiction', 'Fantasy', 'Supernatural', 'Mystery', 'Horror'] },
  { id: 'romantic', label: 'Romantic',        emoji: '💘', any: ['Romance'] },
  { id: 'dark',     label: 'Dark',            emoji: '🌑', any: ['Crime', 'Thriller', 'Horror', 'War', 'Drama'] },
  { id: 'queer',    label: 'Queer',           emoji: '🏳️‍🌈' },
  { id: 'smart',    label: 'Learn something', emoji: '🔭', types: ['Documentary'] },
];

export const TIMES = [
  { id: 'short', label: '30 min', max: 35 },
  { id: 'hour',  label: '1 hour', max: 65 },
];

export const SIZES = [
  { id: 'small', label: 'Short run', test: h => h != null && h <= 12 },
  { id: 'big',   label: 'Long run', test: h => h != null && h >= 25 },
];

/** How well a show answers "what do you feel like", 0 to 1. */
export function feelScore(show, id) {
  const f = FEELS.find(x => x.id === id);
  if (!f) return 0;
  if (id === 'queer') {
    const tier = getRepresentation(show.tvmazeId, { wide: true })?.queer?.tier;
    return { checked: 1, about: 0.95, features: 0.76 }[tier] ?? 0;
  }
  const g = show.genres || [];
  if (f.not?.some(x => g.includes(x))) return 0;
  const label = f.types ? f.types.includes(show.type) : f.any ? f.any.some(x => g.includes(x)) : null;
  const read = moodOf(show, id);
  if (f.types && !label) return 0;
  if (read === null) return label ? 0.5 : 0;
  return label === false ? read * 0.45 : 0.25 + read * 0.75;
}

/* ───────────────────────────────────────────────── who gets to compete ─── */

/** The same show gets the same nudge all day and a different one tomorrow. */
function dailyNudge(key, day) {
  let h = 2166136261;
  for (const c of `${key}|${day}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000 - 0.5;
}

/** Enough people, liking it enough, to spend an evening on their word. */
function credible(show) {
  const r = ratingOf(show);
  if (!r) return false;
  return r.votes != null ? r.votes >= 500 && r.shrunk >= 7 : (show.weight ?? 0) >= 60 && r.value >= 7;
}

/**
 * The shows that could be tonight's answer.
 *
 * Hard rules first, because they are facts: seen it, cannot get it, no time for
 * it. Feelings are scored, because they are not. When the rules leave too few to
 * choose between, they are relaxed one at a time, least important first, and the
 * caller is told which, so the screen can say so instead of quietly cheating.
 *
 * @param ranked shows, best first, carrying _score (and _per for two people)
 * @returns {{ entries:[{show, prior, per}], relaxed:string[] }}
 */
export function shortlist(ranked, {
  feels = [], time = null, size = null, onlyMine = true, mineIds = new Set(),
  languages = new Set(['English']), watched = {}, skip = new Set(),
  day = new Date().toDateString(), limit = 60,
} = {}) {
  const max = TIMES.find(t => t.id === time)?.max ?? null;
  const fits = SIZES.find(s => s.id === size)?.test ?? null;
  const base = [];
  for (const show of ranked) {
    if (skip.has(show.key) || !show.poster) continue;
    if (watched[show.key] && isFinished(show, watched[show.key])) continue;
    if (show.language !== 'English' && !languages.has(show.language)) continue;
    if (!credible(show) || ageOf(show)?.unaired) continue;
    if (max && !(show.averageRuntime <= max)) continue;
    base.push(show);
  }
  const pick = ({ mine, felt, sized }) => {
    const out = [];
    for (const show of base) {
      if (mine && !homeOf(show, mineIds)?.mine) continue;
      if (sized && fits && !fits(estimateHours(show)?.hours ?? null)) continue;
      const f = feels.length ? feels.map(id => feelScore(show, id)) : [];
      // Two feelings means both, so the weaker one decides.
      const feel = f.length ? Math.min(...f) * 0.7 + (f.reduce((a, b) => a + b, 0) / f.length) * 0.3 : 0;
      if (feels.length && feel < felt) continue;
      // A feeling is worth as much as a perfect match: it is about tonight, and
      // rank is about always. At a third of this, a crime fan who asked for
      // cozy was handed The Americans.
      const lift = 45 * feel + 3 * dailyNudge(show.key, day);
      out.push({ show, prior: (show._score ?? 0) + lift, lift });
      // Far enough down that nothing below could climb onto the list.
      if (out.length >= 900) break;
    }
    return out.sort((a, b) => b.prior - a.prior).slice(0, limit);
  };
  const ENOUGH = 8;
  const tries = [
    [{ mine: onlyMine, felt: 0.75, sized: true }, []],
    [{ mine: onlyMine, felt: 0.5, sized: true }, feels.length ? ['mood'] : []],
    [{ mine: onlyMine, felt: 0.5, sized: false }, [...(feels.length ? ['mood'] : []), ...(size ? ['size'] : [])]],
    [{ mine: false, felt: 0.5, sized: false }, [...(feels.length ? ['mood'] : []), ...(size ? ['size'] : []), ...(onlyMine ? ['services'] : [])]],
  ];
  let best = { entries: [], relaxed: [] };
  for (const [rules, relaxed] of tries) {
    const entries = pick(rules);
    if (entries.length > best.entries.length) best = { entries, relaxed };
    if (entries.length >= ENOUGH) break;
  }
  return best;
}

/** One board per person, all over the same shows in the same order. */
export function boardsFor(entries, people = null) {
  if (!people?.length) return [startDecision(entries)];
  return people.map(id => startDecision(
    entries.map(e => ({ show: e.show, prior: (e.show._per?.[id] ?? e.prior) + e.lift }))));
}
