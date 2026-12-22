import { homeOf } from './services.js';
import { ratingOf } from './votes.js';
import { pickOf } from './picks.js';
import { similarity } from './brain.js';
import { ageOf } from './rank.js';

/**
 * The feed: a short list worth scrolling, not a catalogue in order.
 *
 * Everything on it is on a service you pay for, out already, and either well
 * liked by a lot of people, picked by hand, or new. Then it is spread out, so
 * the third hospital drama waits its turn behind something different.
 *
 * @param ranked rows already in order, with _score
 * @param loves shows they love, which decide whether cartoons or reality belong
 */
export function forYou(ranked, { mineIds, loves = [], limit = 150 } = {}) {
  const kinds = new Set(loves.map(s => s.type));
  const child = loves.some(s => s.genres?.includes('Children'));
  const ok = s => {
    if (!s.poster) return false;
    if (mineIds?.size && !homeOf(s, mineIds)?.mine) return false;
    if (pickOf(s)) return true;
    if (s.genres?.includes('Children') && !child) return false;
    if (s.type && s.type !== 'Scripted' && !kinds.has(s.type)) return false;
    const age = ageOf(s);
    if (age?.unaired) return false;
    const r = ratingOf(s);
    if (!r) return false;
    return r.value >= 7.2 ? (r.votes ?? 0) >= 4000 || (age?.months < 12 && (r.votes ?? 0) >= 500) : r.value >= 6.9 && (r.votes ?? 0) >= 40000;
  };
  const pool = [];
  for (const s of ranked) { if (ok(s)) pool.push(s); if (pool.length >= limit * 1.6) break; }
  if (pool.length < 3) return pool;

  const span = Math.max(1, pool[0]._score - pool[Math.min(pool.length - 1, 60)]._score);
  const out = [];
  while (out.length < limit && pool.length) {
    const last = out.slice(-4);
    let best = 0, top = -Infinity;
    // Only the near contenders: this reorders neighbours, it does not promote number 90.
    for (let i = 0; i < Math.min(pool.length, 14); i++) {
      const near = last.reduce((m, s, k) => Math.max(m, ((similarity(s, pool[i]) ?? 0) - 0.45) * (0.7 + 0.1 * k)), 0);
      const same = last.slice(-2).filter(s => s.network === pool[i].network).length;
      const v = pool[i]._score - span * (0.9 * near + 0.09 * same) + (i === 0 ? span * 0.04 : 0);
      if (v > top) { top = v; best = i; }
    }
    out.push(...pool.splice(best, 1));
  }
  return out;
}
