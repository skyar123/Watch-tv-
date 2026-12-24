/**
 * The rating round: which show to ask about next, and what the app would guess.
 *
 * Asking about shows at random wastes most of the questions. A good one is
 * about a show you have probably seen, whose answer the app cannot already
 * call, and which carries tags it knows little about. Guessing out loud first
 * keeps it honest: the hit rate is a real measurement, taken before you answer.
 */
import { tagsOf, tagScore, learnTags, TAGS } from './tags.js';
import { similarity } from './brain.js';
import { ratingOf } from './votes.js';

const ORDER = ['meh', 'fine', 'loved'];

/**
 * Where your own ratings split. If you love half of what you finish, the top
 * half of the scores is "loved"; there is no universal cut-off.
 */
export function cutoffs(model) {
  const n = model.rows.length;
  if (n < 8) return { fine: -0.35, loved: 0.35 };
  const lifts = model.rows.map(r => tagScore(Number(r.key.split(':')[1]), model).lift).sort((a, b) => a - b);
  const meh = model.rows.filter(r => r.v === 'meh').length, fine = model.rows.filter(r => r.v === 'fine').length;
  const at = i => (lifts[Math.max(0, i - 1)] + lifts[Math.min(n - 1, i)]) / 2;
  return { fine: meh ? at(meh) : -Infinity, loved: meh + fine < n ? at(meh + fine) : Infinity };
}

export function guess(show, model, cuts = cutoffs(model)) {
  const t = tagScore(show, model);
  if (!t) return null;
  return { v: t.lift >= cuts.loved ? 'loved' : t.lift >= cuts.fine ? 'fine' : 'meh', ...t };
}

/** Candidates worth asking anyone about: famous, tagged, in a language they watch. */
export function askable(pool) {
  return pool.filter(s => s.language === 'English' && s.poster && tagsOf(s)?.sure
    && (ratingOf(s)?.votes ?? 0) >= 8000);
}

/**
 * @param skip keys already rated, or said to be unseen
 * @param loves shows they love, to judge what they are likely to have watched
 */
export function nextToAsk(cands, model, { skip, loves = [], unseen = [], recent = [], rnd = Math.random }) {
  const cuts = cutoffs(model);
  let best = null;
  const like = loves.slice(-30), not = unseen.slice(-30);
  for (const show of cands) {
    if (skip.has(show.key)) continue;
    const votes = ratingOf(show)?.votes ?? 0;
    const near = list => list.reduce((m, s) => Math.max(m, similarity(s, show) ?? 0), 0);
    // Seen it? Fame, how near it is to what you watch, and not near what you
    // just told us you have never seen.
    const z = 1.5 * (Math.log10(votes) - 4.9) + 2.6 * (near(like) - 0.55) - 1.6 * Math.max(0, near(not) - 0.6);
    const seen = 1 / (1 + Math.exp(-z));
    const tags = tagsOf(show).tags;
    const news = tags.reduce((a, t) => a + 1 / (model.evidence[t].n + 2), 0) / Math.sqrt(tags.length);
    const lift = tagScore(show, model).lift;
    const close = Math.exp(-3 * Math.min(Math.abs(lift - cuts.fine), Math.abs(lift - cuts.loved)));
    // Not three hospital shows in a row.
    const stale = recent.slice(-3).reduce((m, s) => Math.max(m, similarity(s, show) ?? 0), 0);
    const v = seen * (0.35 + news + 0.5 * close) * (1 - 0.6 * stale) * (0.85 + 0.3 * rnd());
    if (!best || v > best.v) best = { show, v };
  }
  return best?.show ?? null;
}

/** What one round changed: the tags that moved most. */
export function changes(before, after) {
  return TAGS.map(tag => ({ tag, by: after.weights[tag] - before.weights[tag], now: after.weights[tag],
                            was: before.weights[tag] }))
    .filter(c => Math.abs(c.by) >= 0.04).sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).slice(0, 3);
}

/** Hide each rating in turn and guess it from the rest. */
export function selfTest(ratings, nudges) {
  let hit = 0, n = 0, pairs = 0, right = 0;
  const rows = [];
  for (const [key, r] of ratings) {
    if (r.w < 1) continue;
    const id = Number(key.split(':')[1]);
    const rest = new Map(ratings); rest.delete(key);
    const m = learnTags(rest, nudges), g = guess(id, m);
    if (!g) continue;
    n++; hit += g.v === r.v; rows.push({ raw: g.raw, v: r.value });
  }
  for (const a of rows) for (const b of rows) if (a.v > b.v) { pairs++; right += a.raw > b.raw ? 1 : a.raw === b.raw ? 0.5 : 0; }
  return { n, hit, order: pairs ? right / pairs : null };
}
export { ORDER };
