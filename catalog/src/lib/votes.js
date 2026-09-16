/**
 * How many people actually rated this, from IMDb's public datasets.
 *
 * Every rating in this app used to be a TVmaze average with no sample size
 * attached, so rank.js had to shrink ratings toward the mean using TVmaze's
 * popularity weight as a stand-in for how many people voted. That was the best
 * available guess and it was a poor one. Checked against real counts, weight
 * is directionally right and wildly noisy:
 *
 *   weight 90-100   median 7,762 votes   but the band runs from 8 to 2,675,589
 *   weight 70-89    median   665 votes                      from 5 to   175,075
 *   weight 50-69    median   202 votes                      from 5 to   319,907
 *
 * A show with eight votes and a show with two and a half million were being
 * treated as equally certain. IMDb publishes the real number, free and without
 * a key, at datasets.imdbws.com, and it is joined here on the IMDb id TVmaze
 * already reports in externals.imdb. Never on the title: matching "Cosmos" by
 * text across two databases is how you attach one show's reputation to
 * another's.
 *
 * Coverage is 42,694 of 81,249 shows. The rest keep the TVmaze rating and say
 * so, because "we do not know how many people voted" is a fact about the show
 * worth showing rather than a gap to paper over.
 */

/** IMDb id -> [rating, numVotes]. Empty until the file lands. */
let VOTES = null;

/** Mean IMDb rating across the 42,694 rated television series, measured. */
export const PRIOR = 6.9;
/**
 * Shrinkage constant, in votes. The median rated series has 215 votes and the
 * lower quartile has 59, so at 300 a typical small show is pulled most of the
 * way back to the mean and a show with tens of thousands is left alone. That is
 * the whole point: a 9.4 from forty people is not evidence.
 */
export const K = 300;

export async function loadVotes(url = '/imdb-votes.json') {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const doc = await res.json();
    VOTES = doc.votes || {};
    return { ok: true, count: Object.keys(VOTES).length, bakedAt: doc.bakedAt };
  } catch (e) {
    // Not fatal. Without it every rating falls back to the TVmaze average and
    // the card says the sample size is unknown, which is what it did before.
    VOTES = VOTES || {};
    return { ok: false, count: 0, reason: e.message };
  }
}

/** For tests and scripts, which have the file on disk rather than over HTTP. */
export function useVotes(map) { VOTES = map || {}; }

/**
 * The best rating available for a show, with its sample size and where it came
 * from, plus the shrunk value the ranker should actually use.
 *
 * @returns {{value:number, votes:number|null, source:'imdb'|'tvmaze',
 *            shrunk:number, certain:boolean}|null}
 */
export function ratingOf(show) {
  const hit = show?.imdbId && VOTES ? VOTES[show.imdbId] : null;
  if (hit) {
    const [value, votes] = hit;
    return {
      value, votes, source: 'imdb',
      shrunk: (votes * value + K * PRIOR) / (votes + K),
      certain: votes >= 1000,
    };
  }
  if (show?.rating == null) return null;
  // No vote count anywhere, so fall back to the old popularity stand-in and
  // mark it uncertain. The constant stays small because weight is not votes.
  const w = show.weight ?? 0;
  return {
    value: show.rating, votes: null, source: 'tvmaze',
    shrunk: (w * show.rating + 25 * 7.0) / (w + 25),
    certain: false,
  };
}

/** "1.4M people", "12,000 people", "41 people". */
export function saySample(votes) {
  if (votes == null) return null;
  if (votes >= 1e6) return `${(votes / 1e6).toFixed(1)}M people`;
  if (votes >= 1e4) return `${Math.round(votes / 1e3)}k people`;
  return `${votes.toLocaleString()} ${votes === 1 ? 'person' : 'people'}`;
}

export const votesLoaded = () => VOTES !== null && Object.keys(VOTES).length > 0;
