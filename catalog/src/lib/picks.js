import PICKS from '../data/picks.json' with { type: 'json' };

/**
 * What a well-watched friend would say about a show, for the ones worth it.
 *
 * Ratings and overlap find shows that are LIKE yours. They cannot tell you that
 * one of them is a wonder and another is merely similar, which is the thing you
 * get from asking somebody. So the best 170 or so carry a hand-written line and
 * a strength from 1 to 3 (scripts/brain/picks.txt). It says how good the show
 * is, never who it is for: that stays the taste model's job.
 */
export const pickOf = show => {
  const p = PICKS[show?.tvmazeId];
  return p ? { strength: p[0], pitch: p[1], on: p[2] || null } : null;
};
