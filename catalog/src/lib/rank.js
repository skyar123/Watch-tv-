/**
 * The ranking algorithm.
 *
 * WHAT THIS OPTIMISES, AND WHY IT DIFFERS FROM NETFLIX
 *
 * Netflix's recommender optimises engagement: the probability you press play
 * and keep the subscription. That objective is well served by hiding things.
 * It will not tell you a show was cancelled on a cliffhanger, because that
 * suppresses starts. It will not tell you the total commitment is sixty hours.
 * It will not say season five is bad. It cannot recommend anything off its own
 * platform. And "Because you watched X" is written after the fact, not the
 * reason the model chose it.
 *
 * This optimises something else: EXPECTED SATISFACTION MINUS REGRET, for a
 * decision made once, tonight. It is allowed to talk you out of things. Every
 * term below is computed from data that was verified to exist, carries its own
 * sentence, and is visible in the app — the detail sheet shows the arithmetic
 * rather than a match percentage.
 *
 * Where it genuinely beats Netflix:
 *   • it states the real reason, and the reason is the cause, not a caption
 *   • it prices the commitment against how long a show you actually finish
 *   • it warns about unresolved endings and shows that fall off
 *   • it optimises for two people at once, not two profiles that never meet
 *   • its exploration is declared instead of hidden
 *
 * Where it does not, and cannot:
 *   • Netflix has co-watch signal from hundreds of millions of accounts. This
 *     has two. Collaborative filtering is not available here, so authorship
 *     kinship stands in for it — weaker on breadth, stronger on explanation.
 */
import { pickOf } from './picks.js';
import { tagScore, sayTags } from './tags.js';
import { scoreShow as tasteScore } from './taste.js';
import { kinshipReason } from './kinship.js';
import { totalTime, regular, cliffhangerRisk, shapeOfShow, isFinished } from './derive.js';
import { getEnding } from '../data/curated.js';
import { sessionPenalty } from './session.js';
import { ratingOf, saySample, PRIOR } from './votes.js';
import { factsOf } from './brain.js';
import { homeOf } from './services.js';
import { featuresOf, prettyFeature, idfOf } from './taste.js';

/* ─────────────────────────────────────────────────────── commitment ───── */

/**
 * How many hours a show asks for.
 *
 * Exact when the episodes are loaded; otherwise estimated from how long it ran
 * and how long an episode is. The estimate is coarse and always labelled — a
 * confident wrong number here would push you into a sixty-hour show.
 */
export function estimateHours(show, now = Date.now()) {
  const exact = totalTime(show);
  if (exact) return { hours: exact.hours, basis: exact.basis, note: exact.note };

  const rt = show.averageRuntime;
  // The episode count itself, from IMDb, for 23,000 shows. A count beats a guess
  // from how many years something ran: the guess had The Office at 14 seasons.
  const known = factsOf(show);
  if (rt && known?.episodes) {
    return { hours: (known.episodes * rt) / 60, basis: 'counted', episodes: known.episodes,
             note: `${known.episodes} episodes at about ${rt} min` };
  }
  if (!rt || !show.premiered) return null;

  const start = +String(show.premiered).slice(0, 4);
  const end = show.ended ? +String(show.ended).slice(0, 4) : new Date(now).getFullYear();
  const years = Math.max(1, end - start + 1);

  // Episode order per year, by format. A 22-minute network comedy runs 20+ a
  // season; a 60-minute prestige drama runs 8-10.
  const perYear = rt <= 30 ? 18 : rt <= 45 ? 13 : 9;
  const episodes = Math.round(years * perYear);
  return {
    hours: (episodes * rt) / 60,
    basis: 'rough',
    note: `roughly ${episodes} episodes over ${years} year${years > 1 ? 's' : ''} at ${rt} min, ` +
          `an estimate, not a count`,
  };
}

/* ──────────────────────────────────────────────────────── recency ───── */

/**
 * How old a show is, in months, and whether it has even aired yet.
 *
 * The baked index carries a full premiere date for anything recent and only a
 * year for the back catalogue, so an unknown month is read as the middle of
 * its year: that is off by at most six months on a show whose exact age has
 * stopped mattering, and it never invents precision it does not have.
 */
export function ageOf(show, now = Date.now()) {
  const p = show.premiered;
  if (!p) return null;
  const exact = /^\d{4}-\d{2}/.test(String(p));
  const t = exact ? Date.parse(p) : Date.parse(`${String(p).slice(0, 4)}-07-01`);
  if (Number.isNaN(t)) return null;
  const months = (now - t) / (1000 * 60 * 60 * 24 * 30.44);
  return { months, exact, unaired: months < 0, date: p };
}

/** Month name for a date we actually have to the day. */
const MONTHS = ['January','February','March','April','May','June',
                'July','August','September','October','November','December'];
const whenItLands = iso => {
  const d = new Date(iso);
  const sameYear = d.getUTCFullYear() === new Date().getUTCFullYear();
  return MONTHS[d.getUTCMonth()] + (sameYear ? '' : ` ${d.getUTCFullYear()}`);
};

/**
 * How long a show this person actually finishes.
 *
 * Netflix knows this about you and does not say. If you finish eight-hour
 * shows and abandon forty-hour ones, a forty-hour recommendation is a bad
 * recommendation no matter how well it matches your genres.
 */
export function appetiteOf(profileView, showsByKey) {
  const finished = [], abandoned = [];
  for (const [key, eps] of Object.entries(profileView.watched || {})) {
    const show = showsByKey.get(key);
    if (!show) continue;
    const t = estimateHours(show);
    if (!t) continue;
    // "Seen it" is a finish. It was being skipped here, because it carries no
    // episode list, so nobody who used the button ever had an appetite.
    if (isFinished(show, eps)) { finished.push(t.hours); continue; }
    if (regular(show.episodes).length) abandoned.push(t.hours);
  }
  if (finished.length < 2) {
    return { known: false, comfortable: null, finished: finished.length,
             note: 'Not enough finished shows to know how long a series you actually see through.' };
  }
  const sorted = finished.slice().sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const longest = Math.max(...finished);
  const bailedAt = abandoned.length ? Math.min(...abandoned) : null;
  return {
    known: true,
    comfortable: longest,
    median,
    bailedAt,
    finished: finished.length,
    note: `You have finished ${finished.length} shows, the longest ${Math.round(longest)} hours` +
          (bailedAt ? `, and dropped one at ${Math.round(bailedAt)} hours` : ''),
  };
}

/* ────────────────────────────────────────────────────────── scoring ───── */

/** What a perfect sit-next-to-your-favourites is worth. Set by measurement. */
let NEAR = 44;
export const tuneNear = v => { NEAR = v; };
/**
 * What a hand pick is worth, by strength. A nudge between close contenders and
 * no more: at 4, 9 and 15 it pushed down shows held-out viewers went on to love
 * (top 50 fell from 25% to 17%, and from 33% to 25%). See scripts/eval-brain.mjs.
 */
let PICK = [0, 1, 2, 4];
export const tunePicks = v => { PICK = v; };
/** What your tag weights are worth, and where nearness stops adding once they speak. */
let TAGW = 30, CAP = 0.5;
export const tuneTags = (w, cap) => { TAGW = w; CAP = cap; };

/**
 * Does it hold up? From season averages over every rated episode.
 *
 * A sag only counts if the show never recovers: a weak middle season is a
 * footnote, a weak last third is a reason not to start.
 */
export function arcOf(show) {
  const q = factsOf(show)?.seasonRatings;
  if (!q || q.length < 3) return null;
  const best = Math.max(...q), at = q.indexOf(best);
  const tail = q.slice(at + 1);
  const last = q[q.length - 1];
  const from = tail.findIndex((v, i) => tail.slice(i).every(x => best - x >= 0.7));
  if (from >= 0 && best - last >= 0.7) {
    return { kind: 'falls', season: at + 2 + from,
      text: `Drops off from season ${at + 2 + from}: ${best.toFixed(1)} at its best, ${last.toFixed(1)} by the end` };
  }
  if (best - last <= 0.15 && best - Math.min(...q) < 0.9) {
    return { kind: 'holds', text: `it stays good, ${last.toFixed(1)} in its last season` };
  }
  return null;
}

/** Who made the shows this person loved: maker name -> the shows. */
export function makersOf(shows) {
  const m = new Map();
  for (const s of shows) for (const p of factsOf(s)?.makers || []) {
    m.set(p, [...(m.get(p) || []), s.name]);
  }
  return m;
}

const term = (name, value, why) => (value ? { name, value: +value.toFixed(2), why } : null);

/**
 * Score one show. Returns every term so the app can show the arithmetic.
 *
 * @returns {{total:number, terms:Array, reason:string|null, warnings:Array, confidence:string}}
 */
export function scoreCandidate(show, ctx) {
  const terms = [];
  const warnings = [];

  // 0. You have already seen this.
  //
  //    Without this, the top of the feed was the shows you just finished:
  //    they match your taste perfectly, because your taste was learned FROM
  //    them. A recommender that recommends what you have watched is a mirror.
  const watchedEps = ctx.watched?.[show.key];
  if (watchedEps) {
    if (isFinished(show, watchedEps)) {
      return { total: -Infinity, terms: [], reason: null, warnings: [], confidence: 'n/a',
               excluded: 'already finished' };
    }
    const done = Object.keys(watchedEps).length;
    terms.push(term('in progress', 2, `you are ${done} episode${done === 1 ? '' : 's'} in`));
  }

  // 1. Taste — learned from saves, finishes and hides.
  //
  //    Saturated on purpose. The raw score is a sum over matching features, so
  //    a show sharing eight features with your history scored +54 while every
  //    other term in this function is worth single digits — taste drowned out
  //    availability, commitment and the ending warnings entirely. tanh keeps a
  //    strong match strong without letting it be the only thing that matters.
  const t = tasteScore(show, ctx.taste);
  const aff = ctx.affinity?.(show);
  const tagged = ctx.tagModel?.contrast > 0 ? tagScore(show, ctx.tagModel) : null;
  if (t.score) {
    // Labels count for half once the map can speak: they are saying the same
    // thing with less to go on, and hearing it twice measured worse.
    terms.push(term('taste', (aff ? 3 : 6) * Math.tanh(t.score / 18), t.reason));
  }

  // 1b. Nearness: how close this sits to the shows you loved, on a map built
  //     from what real people love together. This is the term that can tell
  //     Fleabag from Mrs Brown's Boys. See lib/brain.js; weights were chosen
  //     with scripts/eval-brain.mjs, not by eye.
  if (aff) {
    // Nearness finds the neighbourhood. Past CAP, being nearer still means only
    // "more of the same", and the tags know better which of those you would like.
    const past = Math.max(0, aff.value - CAP);
    const v = NEAR * (aff.value - (tagged ? 0.85 * past * ctx.tagModel.contrast : 0));
    const names = aff.near.filter(x => x.sim > 0.45 && x.loved).slice(0, 2).map(x => x.show.name);
    terms.push(term('close to what you love', v,
      v > 0 && names.length ? `people who love ${names.join(' and ')} tend to love this`
        : v < 0 && aff.against ? `close to ${aff.against.show.name}, which you passed on` : null));
    // Among equally good matches, the one a lot of people have finished is the
    // safer evening. Log scale, so a million viewers is not a thousand times a
    // thousand. No sentence: "it is famous" is not a reason to give anyone.
    terms.push(term('well known', 1.5 * (Math.log10((ratingOf(show)?.votes ?? 0) + 30) - 1.5), null));
  }

  // 1b2. What it is like, against what you turn out to like. lib/tags.js.
  if (tagged) terms.push(term('your kind of show', TAGW * ctx.tagModel.contrast * tagged.lift * (tagged.sure ? 1 : 0.5), sayTags(tagged)));

  // 1b3. Somebody who knows television would press it on you. lib/picks.js.
  //      Only once there is a taste to aim it with; cold, it would just be a list.
  const pick = (aff || tagged) && pickOf(show);
  if (pick) terms.push(term('hand picked', PICK[pick.strength], null));

  // 1c. The same maker, known offline and at once for every show on the map.
  const maker = ctx.makers && factsOf(show)?.makers.find(m => ctx.makers.has(m));
  if (maker && !ctx.kinship?.get(show.tvmazeId)) {
    const from = ctx.makers.get(maker).filter(n => n !== show.name);
    if (from.length) terms.push(term('made by', 4, `from ${maker}, who made ${from.slice(0, 2).join(' and ')}`));
  }

  // 2. Kinship — the people behind what you finished made this too.
  const kin = ctx.kinship?.get(show.tvmazeId);
  if (kin) terms.push(term('made by', Math.min(kin.score, 8) * 1.2, kinshipReason(kin)));

  // 3. Quality — a rating, shrunk toward the mean by how little is known.
  //
  //    TVmaze gives no vote count, so a 9.5 from a handful of people looks
  //    identical to an 8.5 from thousands. Untreated, the top of the feed
  //    filled with obscure highly-rated oddities. `weight` is TVmaze's own
  //    popularity measure and stands in for sample size: a rating on a
  //    weight-5 show is pulled most of the way back to the 7.0 median, while a
  //    rating on a weight-95 show is left almost alone.
  const rated = ratingOf(show);
  if (rated) {
    // The shrinkage now uses the REAL number of voters where IMDb has one. It
    // used to use TVmaze's popularity weight as a stand-in, which is
    // directionally right and wildly noisy: checked against real counts, the
    // weight 90-100 band runs from 8 votes to 2,675,589. A show with eight
    // votes and a show with two and a half million were being treated as
    // equally certain. See lib/votes.js.
    const value = (rated.shrunk - PRIOR) * 1.6;
    terms.push(term('rated', value,
      rated.source === 'imdb'
        ? `rated ${rated.value.toFixed(1)} by ${saySample(rated.votes)} on IMDb`
        : rated.value != null && (show.weight ?? 0) >= 40
          ? `rated ${rated.value.toFixed(1)} on TVmaze`
          : `rated ${rated.value.toFixed(1)}, but by few enough people to be uncertain`));
  } else {
    // 3b. Nobody has rated it.
    //
    //     This was silently free, and that is how adding a recency bonus put
    //     "Nation's Dumbest" above Breaking Bad on a cold start. A rating of
    //     8.8 is worth +2.9 here and a rating of 5.5 is worth a penalty, but
    //     NO rating scored zero, so an unrated show collected the recency
    //     bonus with nothing on the other side of the ledger, and 85 of the
    //     top 100 became unrated 2026 premieres.
    //
    //     Unknown is not the same as average, and for an app whose objective
    //     is satisfaction minus REGRET it is the more expensive of the two.
    //     Only 36% of the index has a rating at all; the rest is a gamble, and
    //     the card says so instead of quietly pricing it as a sure thing.
    terms.push(term('unproven', -1.4, 'nobody has rated it yet'));
  }
  if (show.episodes) {
    const shape = shapeOfShow(show);
    const falls = shape?.notes.find(n => n.kind === 'falls-off');
    const holds = shape?.notes.find(n => n.kind === 'stays-good');
    if (falls) { terms.push(term('falls off', -2, falls.text)); warnings.push(falls.text); }
    if (holds) terms.push(term('holds up', 1.5, holds.text));
  } else {
    const arc = arcOf(show);
    if (arc?.kind === 'falls') { terms.push(term('falls off', -3, arc.text)); warnings.push(arc.text); }
    if (arc?.kind === 'holds') terms.push(term('holds up', 1.5, arc.text));
  }

  // 4. Availability — worth a lot, because a show you cannot watch is not a
  //    recommendation. Netflix only ever shows you its own catalogue; this
  //    knows about all your services and says which one.
  const avail = ctx.availabilityFor?.(show);
  if (avail?.known) {
    if (avail.onMine.length) {
      terms.push(term('on your services', 4,
        `on ${avail.onMine.map(p => p.canon).join(' and ')}`));
    } else {
      terms.push(term('not on your services', -5, 'not on anything you subscribe to'));
      warnings.push('You cannot stream this on your services.');
    }
  }

  // 4b. No live availability, so fall back on where the show LIVES. This was
  //     missing entirely: the app asked which services you pay for and then
  //     ranked as if it had never asked.
  if (!avail?.known && ctx.mineIds?.size) {
    const home = homeOf(show, ctx.mineIds);
    if (home?.mine) terms.push(term('your services', 4, `${home.usually ? 'usually ' : ''}on ${home.name}`));
    else if (home) terms.push(term('elsewhere', -6, `at home on ${home.name}, which you do not have`));
  }

  // 5. Commitment — priced against what you actually finish.
  const hours = estimateHours(show);
  if (hours && ctx.appetite?.known) {
    const over = hours.hours / Math.max(4, ctx.appetite.comfortable);
    if (over > 1.4) {
      const penalty = -Math.min(4, (over - 1) * 2.2);
      terms.push(term('long', penalty,
        `about ${Math.round(hours.hours)} hours, and the longest you have finished is ` +
        `${Math.round(ctx.appetite.comfortable)}`));
      if (over > 2.5) warnings.push(`${Math.round(hours.hours)} hours is well past anything you have finished.`);
    } else if (hours.hours <= ctx.appetite.comfortable) {
      terms.push(term('fits', 0.8, `about ${Math.round(hours.hours)} hours, within your range`));
    }
  }

  // 6. Regret — the thing an engagement objective would never surface.
  const ending = cliffhangerRisk(show, getEnding(show.tvmazeId));
  if (ending && (ending.level === 'cliffhanger' || ending.level === 'elevated')) {
    const checked = ending.confidence === 'checked';
    terms.push(term('unresolved ending', checked ? -3.5 : -1.5,
      checked ? 'it ends unresolved, hand-checked' : 'the ending may not land'));
    warnings.push(ending.why);
  }

  // 6b. Mood, as distinct from taste. A run of hides right now outweighs a
  //     general preference, and it is deliberately not learned — see
  //     lib/session.js for why an evening's mood must not become a profile.
  const mood = sessionPenalty(featuresOf(show));
  if (mood) {
    terms.push(term('not tonight', mood.penalty,
      `${prettyFeature(mood.feature)}: ${mood.why}`));
  }

  // 7. Fatigue — you have scrolled past this recently.
  if (ctx.seen?.[show.key] && Date.now() - ctx.seen[show.key] < 86400000) {
    terms.push(term('seen recently', aff ? -8 : -3.5, 'you scrolled past this today'));
  }

  // 7b. Recency.
  //
  //     There was no term here at all, and the omission was not neutral: every
  //     other quality signal in this function is something a show ACCUMULATES.
  //     A rating needs voters, a popularity weight needs viewers, kinship needs
  //     a body of work. A show released three weeks ago has had no time to earn
  //     any of them, so a scoring function built only from those terms will
  //     rank 2008 above 2026 forever, and a cold feed came out 49% pre-2010.
  //     "What is on now" is a real reason to watch something, and it was the
  //     one reason the model could not express.
  //
  //     Two honest limits on it. It decays to nothing over three years, so it
  //     is a tilt and not a sort. And a show that has not aired yet gets the
  //     opposite of a bonus, because "premieres in eleven weeks" is not an
  //     answer to what to watch tonight. The index carries those, and without
  //     this they would have ridden the recency bonus straight to the top.
  const age = ageOf(show, ctx.now);
  if (age?.unaired) {
    terms.push(term('not out yet', aff ? -40 : -7,
      age.exact ? `it does not premiere until ${whenItLands(age.date)}`
                : `it has not aired yet`));
    warnings.push(age.exact
      ? `Not out yet: it premieres ${whenItLands(age.date)}.`
      : `This has not aired yet.`);
  } else if (age) {
    // 2.2 at release, half of that by ten months, gone by three years. It is
    // deliberately smaller than the quality terms: recency is a tilt, not a
    // sort, and at 3.5 it WAS a sort. See the unproven term above.
    const lift = 2.2 * Math.exp(-age.months / 14);
    if (lift > 0.25) {
      const m = age.months;
      terms.push(term('new', lift,
        !age.exact ? `new this year`
        : m < 1.5 ? 'out in the last few weeks'
        : m < 7   ? `new, out ${whenItLands(age.date)}`
        : `fairly new, from ${new Date(age.date).getUTCFullYear()}`));
    }
  }

  // 7c. On the air right now. TVmaze has an episode still scheduled for it,
  //     which is a fact rather than an inference. Worth saying out loud in
  //     both directions: it is current, and it is not bingeable yet.
  if (show.airing && !age?.unaired) {
    terms.push(term('on the air', 0.8, 'new episodes are airing now'));
  }

  // 8. Popularity, as a PRIOR that decays.
  //
  //    With no history there is nothing to say about you, so the best available
  //    guess is what people broadly love — and as a weak tiebreak that was not
  //    enough: a cold feed opened on an HGTV Christmas special rated 9.5 ahead
  //    of Breaking Bad, because the rating term outweighed being one of the
  //    most-watched shows on television.
  //
  //    So popularity starts strong and recedes as evidence about you arrives.
  //    By a dozen signals it is back to a tiebreak and your taste decides.
  const evidence = ctx.taste?.sampleSize ?? 0;
  const priorWeight = 6 / (1 + evidence / 3);
  terms.push(term('popular', ((show.weight ?? 0) / 100) * priorWeight,
    evidence === 0 && (show.weight ?? 0) >= 90
      ? 'one of the most watched shows on TVmaze, shown while it learns you'
      : null));

  const kept = terms.filter(Boolean);
  const total = kept.reduce((a, x) => a + x.value, 0);

  return {
    total,
    terms: kept.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)),
    reason: headline(kept),
    warnings,
    confidence: ctx.taste?.sampleSize >= 12 ? 'good'
              : ctx.taste?.sampleSize >= 5 ? 'thin' : 'guessing',
  };
}

/** One sentence, built from the terms that actually moved the number. */
function headline(terms) {
  const positive = terms.filter(t => t.value > 0.5 && t.why).sort((a, b) => b.value - a.value);
  if (!positive.length) return null;
  const lead = positive[0].why;
  const second = positive[1]?.why;
  // Two clauses maximum. A card is not a report.
  return second && second !== lead ? `${lead}, and ${second}` : lead;
}

/* ───────────────────────────────────────────────────────── ordering ───── */

/**
 * The shows worth the full arithmetic, and everything else.
 *
 * Scoring all 82,000 twice froze a phone for seconds, to order shows nobody
 * has heard of. Anything with real viewers, a hand pick, something new, or a
 * show you have touched gets scored. The rest follows by popularity, so search
 * and the grid still reach all of it.
 */
export function worthScoring(pool, touched = {}, languages = null) {
  const near = [], far = [];
  const recent = String(new Date().getFullYear() - 1);
  for (const s of pool) {
    const v = ratingOf(s)?.votes ?? 0;
    (touched[s.key] || pickOf(s) || ((!languages?.size || languages.has(s.language)) && (v >= 4000 || (s.weight ?? 0) >= 88 || (s.premiered >= recent && (s.weight ?? 0) >= 60)))
      ? near : far).push(s);
  }
  far.sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
  return { near, far };
}

/**
 * Rank the catalogue for one person.
 *
 * Exploration is deliberate and declared. A recommender that only ever shows
 * you the argmax collapses onto a narrow band of what you already liked, and
 * you stop finding anything. One slot in seven is given to a strong show the
 * model is NOT confident about, and the card says so out loud rather than
 * pretending it was a match.
 */
/**
 * `curated` is how far down the list the careful interleaving applies, NOT how
 * much of the catalogue you get. It used to be both, and that was the bug:
 * `limit = 400` meant the app was handed 457 rows out of 32,138 and the other
 * 31,681 could not be reached by any amount of scrolling. Measured per service,
 * you could get to 11 of 206 Apple TV shows, 4 of 215 on HBO Max, 1 of 155 on
 * Peacock and none at all of AMC+.
 *
 * Everything is now returned in rank order. The top `curated` slots keep the
 * exploration interleave, because that is where the ordering is worth thinking
 * about, and the tail follows in plain descending score. Scoring already ran
 * over every candidate, so this costs a slice rather than any more work.
 */
export function rankCatalogue(candidates, ctx, { curated = 400, exploreEvery = 7, scores = null } = {}) {
  const scored = [];
  for (const show of candidates) {
    if (ctx.notForMe?.[show.key]) continue;
    if (ctx.hideUnavailable) {
      const a = ctx.availabilityFor?.(show);
      if (a?.known && !a.onMine.length) continue;
    }
    // Already worked out, when the caller spread the arithmetic over several frames.
    const s = scores?.get(show) ?? scoreCandidate(show, ctx);
    // A finished show scores -Infinity rather than being filtered inside
    // scoreCandidate, so it has to be dropped here too — otherwise it fell
    // through to the exploration pool and came back as "a stretch".
    if (s.excluded) continue;
    scored.push({ show, ...s });
  }
  scored.sort((a, b) => b.total - a.total);

  const head = scored.slice(0, curated);
  const tail = scored.slice(curated);
  // Candidates that are good on their own merits but that the taste model has
  // nothing to say about — the honest definition of "a stretch".
  const unknown = tail
    .filter(s =>
      !s.terms.some(t => (t.name === 'taste' || t.name === 'close to what you love' || t.name === 'your kind of show') && t.value > 1.5) &&
      (s.show.rating ?? 0) >= 7.6 &&
      // Popular enough that the rating means something — see the shrinkage
      // note above. Without this the stretch slot offered a Russian cartoon.
      (s.show.weight ?? 0) >= 60 &&
      // A stretch still has to be watchable by this person: exploration is not
      // a licence to ignore the language they speak.
      (!ctx.languages?.size || ctx.languages.has(s.show.language)) &&
      // And it is still a recommendation. Offering a 218-hour show to someone
      // whose longest finish is twelve is not adventurous, it is useless, and
      // the first version did exactly that.
      !s.warnings.length)
    .sort((a, b) => (b.show.rating ?? 0) - (a.show.rating ?? 0));

  if (!unknown.length) return head.concat(tail);

  const out = [];
  const promoted = new Set();
  let u = 0;
  for (let i = 0; i < head.length; i++) {
    out.push(head[i]);
    if ((i + 1) % exploreEvery === 0 && u < unknown.length) {
      const pick = unknown[u++];
      promoted.add(pick.show.key);
      out.push({
        ...pick,
        explore: true,
        reason: `A stretch: nothing in your history points here, but it is rated ` +
                `${pick.show.rating.toFixed(1)}`,
      });
    }
  }
  // The rest of the catalogue, in rank order, minus the ones already pulled up
  // into an exploration slot. Without that subtraction a stretch pick appeared
  // twice and React had two children with the same key.
  for (const s of tail) if (!promoted.has(s.show.key)) out.push(s);
  return out;
}

/**
 * Rank for two people at once.
 *
 * The objective is the WORST of the two scores, not the sum. A show one of you
 * actively dislikes makes for a bad evening even if the other adores it, and
 * summing hides exactly that. Netflix has profiles; it does not have this.
 */
export function rankTogetherCatalogue(candidates, people, ctx, { limit = Infinity } = {}) {
  const common = commonGround(people);
  const scored = [];
  for (const show of candidates) {
    if (ctx.notForMe?.[show.key]) continue;
    const per = people.map(p => ({
      person: p,
      s: scoreCandidate(show, { ...ctx, taste: p.taste, kinship: p.kinship,
                                appetite: p.appetite, affinity: p.affinity, makers: p.makers, tagModel: p.tagModel }),
    }));
    if (per.some(x => x.s.excluded)) continue;   // one of you has finished it
    const scores = per.map(x => x.s.total);
    const worst = Math.min(...scores);
    const spread = Math.max(...scores) - worst;

    // Shared ground is worth more than the sum of two separate enthusiasms:
    // a thing you BOTH already like is the actual answer to "what do we watch".
    //
    // Counted by STRENGTH rather than by how many features happen to line up.
    // Two features you both mildly tolerate used to outscore one you are both
    // certain about, which is how the Together list filled with the broadly
    // acceptable middle instead of the things you actually have in common.
    const feats = featuresOf(show);
    const agree = feats.filter(f => common.agreed.has(f))
                       .sort((a, b) => (common.strength.get(b) ?? 0) - (common.strength.get(a) ?? 0));
    const clash = feats.filter(f => common.contested.has(f))
                       .sort((a, b) => (common.strength.get(b) ?? 0) - (common.strength.get(a) ?? 0));
    const agreeOn = agree.reduce((n, f) => n + (common.strength.get(f) ?? 0), 0);
    const clashOn = clash.reduce((n, f) => n + (common.strength.get(f) ?? 0), 0);

    /**
     * Whether you are BOTH leaning in, as opposed to neither of you objecting.
     *
     * Taste counts twice on this screen, and deliberately. Every other term in
     * a personal score is a fact about the show: its rating, its length, how
     * recent it is. Two people share those by definition, so summing two
     * personal scores quietly makes the shared part of the answer the part
     * that has nothing to do with either of you. A well-reviewed show nobody
     * here has any signal for beat a show one of you would love and the other
     * would happily sit through, and the Together list filled with the
     * broadly acceptable middle: correct by the arithmetic, useless on a sofa.
     *
     * The minimum, so it is only positive when it is true of both of you, and
     * so one person's enthusiasm cannot buy the other's indifference.
     */
    const leanEach = per.map(x => x.s.terms
      .filter(t => t.name === 'taste' || t.name === 'close to what you love' || t.name === 'your kind of show')
      .reduce((n, t) => n + t.value, 0));
    const bothLean = Math.min(...leanEach);

    scored.push({
      show, per,
      terms: [
        ...per.flatMap(x => x.s.terms.map(t => ({ ...t, person: x.person.name }))),
        ...(agree.length ? [{ name: 'you both like', value: +(agreeOn * 1.4).toFixed(2),
          why: `${agree.slice(0, 2).map(prettyFeature).join(' and ')}, you both do` }] : []),
        ...(clash.length ? [{ name: 'you disagree', value: -(clashOn * 1.1).toFixed(2),
          why: `${clash.slice(0, 2).map(prettyFeature).join(' and ')}, which one of you likes and the other does not` }] : []),
        ...(Math.abs(bothLean) > 0.05 ? [{ name: 'both of you', value: +(bothLean * 1.6).toFixed(2),
          why: bothLean > 0
            ? `the one of you who is less keen still leans towards this`
            : `one of you leans away from this` }] : []),
      ],
      // Weighted to whoever wants it least, and penalised when you are far
      // apart, because "one of us will be bored" is the real failure mode.
      total: worst * 2 + scores.reduce((a, b) => a + b, 0) * 0.4 - spread * 0.3
             + agreeOn * 1.4 - clashOn * 1.1 + bothLean * 1.6,
      warnings: [...new Set(per.flatMap(x => x.s.warnings))],
      agree: agree.map(prettyFeature),
      clash: clash.map(prettyFeature),
      // "You both like on ABC" is a fact about a channel, not a reason.
      reason: togetherHeadline(per, agree.filter(f => !/^(network|era|status|length|lang):/.test(f)), clash),
      confidence: per.every(x => x.s.confidence === 'good') ? 'good'
                : per.some(x => x.s.confidence === 'guessing') ? 'guessing' : 'thin',
    });
  }
  // Everything, in rank order. The 400-row cap that used to be here made most
  // of the catalogue unreachable for two people just as it did for one.
  scored.sort((a, b) => b.total - a.total);
  return Number.isFinite(limit) ? scored.slice(0, limit) : scored;
}

/**
 * Where two people's tastes meet, and where they collide.
 *
 * This is the thing Netflix has no concept of. It has profiles, and profiles
 * never speak to each other; there is no model of a household, so there is no
 * way to say "you disagree about horror". Knowing that is more useful than any
 * single recommendation, because it explains the evenings that go wrong.
 */
/**
 * How specific a feature has to be before two people agreeing about it counts
 * as taste. 1.0 in inverse-document-frequency is roughly "on less than a third
 * of the catalogue", which keeps genres and networks and drops language.
 */
const MIN_DISTINCTIVE = 1.0;

/** And how many times each of you has to have met it. */
const MIN_SIGHTINGS = 2;

export function commonGround(people, threshold = 0.5) {
  const agreed = new Set(), contested = new Set(), strength = new Map();
  if (people.length < 2) return { agreed, contested, strength };
  const all = new Set(people.flatMap(p => Object.keys(p.taste?.weights || {})));
  for (const f of all) {
    // A shared taste has to be for something more specific than a third of
    // television. Without this rule the answer was always "you both like in
    // English", on 13 of 15 recommendations, because two people who both watch
    // English-language television agree about it completely and it tells them
    // nothing. Language is a fact about a household, not a taste within one.
    //
    // Stated as distinctiveness rather than as a ban on lang:, because two
    // people who both seek out Spanish-language television HAVE found something
    // real about themselves and should be told so.
    if (idfOf(f) < MIN_DISTINCTIVE) continue;

    // And it has to have come up more than once for each of you. "You both
    // like Apple TV" off one show each is not a finding about a household, it
    // is a coincidence between two shows, and believing it turned the whole
    // Together list into one streaming service's catalogue. A personal lean is
    // allowed to rest on a single sighting; a claim about the two of you is not.
    if (people.some(p => (p.taste?.seenOn?.[f] ?? 0) < MIN_SIGHTINGS)) continue;

    const ws = people.map(p => p.taste?.weights?.[f] ?? 0);
    if (ws.every(w => w >= threshold)) {
      agreed.add(f);
      // Worth whatever the LEAST enthusiastic of you thinks. An agreement is
      // only as strong as the person who cares least about it.
      strength.set(f, Math.min(...ws));
    } else if (Math.max(...ws) >= threshold && Math.min(...ws) <= -threshold) {
      // A real clash: one of you clearly likes it and another clearly does not.
      contested.add(f);
      strength.set(f, Math.max(...ws) - Math.min(...ws));
    }
  }
  return { agreed, contested, strength };
}

/** A readable summary of the household, for the Together screen. */
export function describeCommonGround(people) {
  const { agreed, contested, strength } = commonGround(people);
  const rank = f => Math.abs(strength.get(f) ?? 0);
  const top = set => [...set].sort((a, b) => rank(b) - rank(a)).slice(0, 4).map(prettyFeature);
  return {
    agreed: top(agreed),
    contested: top(contested),
    enough: people.every(p => (p.taste?.sampleSize ?? 0) >= 4),
  };
}

function togetherHeadline(per, agree = [], clash = []) {
  // The best reason there is: shows you both love, whose fans love this.
  const near = per.map(x => x.s.terms.find(t => t.name === 'close to what you love' && t.value > 0)?.why);
  if (near.every(Boolean) && new Set(near).size === 1) return near[0];
  const kind = per.map(x => x.s.terms.find(t => t.name === 'your kind of show' && t.value > 0)?.why);
  if (kind.every(Boolean) && new Set(kind).size === 1) return kind[0];
  if (agree.length) {
    return `You both like ${agree.slice(0, 2).map(prettyFeature).join(' and ')}.` +
           (clash.length ? ` (You differ on ${prettyFeature(clash[0])}.)` : '');
  }

  // Nothing shared to point at, so fall back to why each of you separately
  // might want it. Preferring a reason that is actually DIFFERENT for each of
  // you: the old version took each person's top term, and each person's top
  // term is almost always the show's rating, so it printed
  //
  //   Skylar: rated 9.5 by 27k people on IMDb · Anja: rated 9.5 by 27k people on IMDb
  //
  // which is one fact about the show, said twice, with two names stuck on it.
  // It looks like personalisation and is the exact opposite of it.
  const ranked = per.map(x => x.s.terms.filter(t => t.value > 0.5 && t.why)
                                       .sort((a, b) => b.value - a.value));
  const mine = ranked.map((list, i) =>
    list.find(t => !ranked.some((other, j) => j !== i && other.some(u => u.why === t.why))));
  // Whoever has something of their own to say, says it. Requiring ALL of you
  // to have one threw away a real reason whenever the other person's signal
  // happened to be just under the bar, and printed "nothing points here" over
  // the top of it.
  const said = per.map((x, i) => mine[i] && `${x.person.name}: ${mine[i].why}`).filter(Boolean);
  if (said.length) return said.join(' · ');

  // Everything either of you might like it for is the same thing. Say it once,
  // and say that it is not personal, because it is not.
  const shared = ranked.flat()[0];
  return shared
    ? `Nothing either of you has taught it points here, but ${shared.why}`
    : 'Neither of you has taught it enough to say';
}
