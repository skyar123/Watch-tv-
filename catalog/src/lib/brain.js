/**
 * The map of television: which shows are actually alike.
 *
 * WHY THIS EXISTS
 *
 * The taste model in taste.js reads labels. It can learn that you like
 * half-hour comedies on the BBC, and to it Fleabag and Mrs Brown's Boys are the
 * same show, because every label they carry is the same. No amount of
 * reweighting fixes that; the information is not in the labels.
 *
 * So every show gets a position, 64 numbers, baked offline from two sources:
 *
 *   1. What real people loved together. 1.5 million television ratings from
 *      945,000 viewers (Amazon Reviews 2023, public research data), reduced to
 *      which shows are loved by the SAME people more often than their
 *      popularity explains. This is the signal the README used to say this app
 *      could never have.
 *   2. What each show is about. Its synopsis read by a language model, plus
 *      genre and who made it. This places a show nobody has rated yet, which
 *      includes everything from the last couple of years, near its real kin.
 *
 * Where a show has plenty of ratings the first decides; where it has none the
 * second does; in between they are blended by how much evidence there is.
 * scripts/brain/ builds it and scripts/eval-brain.mjs measures it, on people
 * the map has never seen.
 *
 * Nothing about you is in the file and nothing about you leaves the phone.
 */
import { loadTags } from './tags.js';


let B = null;      // { n, dim, ids, vec, mood, moods, at:Map, facts, people }

export const brainReady = () => B !== null;

/** Little-endian: u32 n, u32 dim, u32 moods, n×u32 ids, n×dim i8, n×moods u8. */
export function parseBrain(buf, facts) {
  const head = new Uint32Array(buf, 0, 3);
  const [n, dim, nm] = head;
  const ids = new Uint32Array(buf, 12, n);
  const raw = new Int8Array(buf, 12 + 4 * n, n * dim);
  const mood = new Uint8Array(buf, 12 + 4 * n + n * dim, n * nm);
  const vec = new Float32Array(n * dim);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let d = 0; d < dim; d++) s += raw[i * dim + d] ** 2;
    const k = 1 / (Math.sqrt(s) || 1);
    for (let d = 0; d < dim; d++) vec[i * dim + d] = raw[i * dim + d] * k;
  }
  const at = new Map();
  ids.forEach((id, i) => at.set(id, i));
  B = { n, dim, ids, vec, mood, moods: facts?.moods || [], at,
        facts: facts?.facts || {}, people: facts?.people || [] };
  return { n, dim };
}

export async function loadBrain() {
  if (B) return { ok: true, count: B.n };
  try {
    const m = await (await fetch('/brain-manifest.json',
      { cache: 'no-cache', signal: AbortSignal.timeout(8000) })).json();
    const get = async u => {
      const r = await fetch(u, { signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
      return r;
    };
    const [buf, facts] = await Promise.all([
      get(m.vectors).then(r => r.arrayBuffer()), get(m.facts).then(r => r.json())]);
    parseBrain(buf, facts);
    await loadTags(m.tags);
    return { ok: true, count: B.n };
  } catch (e) {
    // Without it the ranker falls back to labels, which is what it always did.
    return { ok: false, count: 0, reason: e.message };
  }
}

const rowOf = show => B?.at.get(show?.tvmazeId ?? show) ?? -1;
export const hasVector = show => rowOf(show) >= 0;

function dotRows(a, b) {
  const { vec, dim } = B;
  let s = 0;
  for (let d = 0, x = a * dim, y = b * dim; d < dim; d++) s += vec[x + d] * vec[y + d];
  return s;
}

/** How alike two shows are, -1 to 1, or null when either is off the map. */
export function similarity(a, b) {
  const x = rowOf(a), y = rowOf(b);
  return x < 0 || y < 0 ? null : dotRows(x, y);
}

/** The shows closest to one show, out of a candidate list. */
export function neighbours(show, candidates, limit = 12) {
  const x = rowOf(show);
  if (x < 0) return [];
  const out = [];
  for (const c of candidates) {
    const y = rowOf(c);
    if (y >= 0 && y !== x) out.push({ show: c, sim: dotRows(x, y) });
  }
  return out.sort((a, b) => b.sim - a.sim).slice(0, limit);
}

/** How strongly a show reads as a mood, 0 to 1, as a rank among all shows. */
export function moodOf(show, mood) {
  const x = rowOf(show), m = B ? B.moods.indexOf(mood) : -1;
  return x < 0 || m < 0 ? null : B.mood[x * B.moods.length + m] / 255;
}

/**
 * How near a show sits to everything this person has loved, and to everything
 * they have turned down.
 *
 * WHY THE NEAREST FEW AND NOT THE AVERAGE. Someone who loves Breaking Bad and
 * The Great British Bake Off does not want the show halfway between them.
 * Averaging taste into one point is how recommenders arrive at the bland
 * middle. Each candidate is judged by the handful of loved shows it is
 * closest to, so two unrelated passions stay two passions.
 *
 * @param signals [{ show, w }] w > 0 for liked, < 0 for rejected
 * @returns (show) => { value, near:[{show, sim}], against } | null
 */
export function buildAffinity(signals, { k = 3 } = {}) {
  if (!B) return () => null;
  const pos = [], neg = [];
  for (const s of signals) {
    const r = rowOf(s.show);
    if (r < 0 || !s.w) continue;
    (s.w > 0 ? pos : neg).push({ r, show: s.show, w: Math.abs(s.w) });
  }
  if (!pos.length && !neg.length) return () => null;
  const maxW = Math.max(1e-6, ...pos.map(p => p.w), ...neg.map(p => p.w));

  const top = (row, list) => {
    const best = [];
    for (const p of list) {
      if (p.r === row) continue;
      const sim = dotRows(row, p.r);
      const v = sim * (0.55 + 0.45 * p.w / maxW);
      if (best.length < k || v > best[best.length - 1].v) {
        best.push({ show: p.show, sim, v, loved: p.w >= 0.7 * maxW });
        best.sort((a, b) => b.v - a.v);
        if (best.length > k) best.pop();
      }
    }
    return best;
  };

  return show => {
    const row = rowOf(show);
    if (row < 0) return null;
    const near = top(row, pos), far = top(row, neg);
    const mean = l => (l.length ? l.reduce((a, x) => a + x.v, 0) / l.length : 0);
    // A no only counts when the show is closer to it than to anything you
    // like. Otherwise passing on one thriller would sink every thriller for
    // someone whose favourite five shows are thrillers.
    const pull = mean(near);
    const push = Math.max(0, mean(far) - Math.max(0, pull) * 0.6);
    return { value: pull - 0.7 * push, near, against: far[0] || null, push };
  };
}

/** Episode count, season averages, finale and makers, from IMDb's datasets. */
export function factsOf(show) {
  const f = B?.facts[show?.tvmazeId ?? show];
  if (!f) return null;
  return { episodes: f.e ?? null, seasons: f.s ?? null, seasonRatings: f.q || null,
           finale: f.f ?? null, makers: (f.c || []).map(i => B.people[i]).filter(Boolean) };
}
