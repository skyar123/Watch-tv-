/**
 * Collections: ways into the catalogue that are not a service.
 *
 * Browsing by who broadcasts something is useful and it is not how anyone
 * actually decides. These are the other questions: what are people talking
 * about right now, what has a woman at the centre of it, what is queer.
 *
 * Every one is computed from data that was fetched and checked, and every one
 * can say why a show is in it. That is the whole difference from a streaming
 * service's rows, which are unfalsifiable by design: "Trending Now" cannot be
 * argued with because nothing about it is stated.
 */
import { ageOf } from './rank.js';
import { getRepresentation } from './representation.js';
import { leadOf } from './cast.js';

/* ────────────────────────────────────────────────────────────── buzz ───── */

/**
 * Shows the press is writing about, right now.
 *
 * This is the one collection here with no bought data behind it and it is the
 * most honest "trending" this app can offer: thirteen publications were
 * fetched, their articles were matched to shows by lib/newsmatch.js, and a
 * show is in this list because a named outlet wrote about it, with the
 * headline attached. Compare that to a row labelled Trending, which is a claim
 * with no evidence and no way to check it.
 *
 * Press coverage alone skews to whatever the trades covered this morning, so a
 * show that is genuinely on the air right now counts too, at a lower weight.
 * Both reasons are recorded and the card says which one applies.
 *
 * @param shows      the catalogue
 * @param articles   news items, each already carrying its matched shows
 */
export function buzzing(shows, articles = [], { now = Date.now() } = {}) {
  /** show key -> the articles that named it */
  const press = new Map();
  for (const a of articles) {
    for (const hit of a.shows || []) {
      const list = press.get(hit.show.key) || [];
      // A headline is stronger evidence than a passing mention in a summary.
      list.push({ title: a.title, source: a.source, url: a.url,
                  at: a.publishedAt, where: hit.where });
      press.set(hit.show.key, list);
    }
  }

  const out = [];
  for (const show of shows) {
    const hits = press.get(show.key);
    const age = ageOf(show, now);
    const fresh = age && !age.unaired && age.months < 4;
    const airing = Boolean(show.airing);
    if (!hits && !airing && !fresh) continue;

    const headline = hits?.find(h => h.where === 'headline') || hits?.[0];
    // Press is worth far more than being on the air, because it is evidence
    // about attention rather than about a schedule.
    const score = (hits ? 6 + Math.min(hits.length, 4) * 2 : 0) +
                  (hits?.some(h => h.where === 'headline') ? 3 : 0) +
                  (airing ? 2.5 : 0) + (fresh ? 2 : 0) +
                  (show.weight ?? 0) / 40;

    out.push({
      show, score,
      articles: hits || [],
      why: headline
        ? `${headline.source} wrote about it: “${trim(headline.title, 70)}”`
        : airing ? 'New episodes are airing right now'
                 : `Out ${age.exact ? 'in the last few weeks' : 'this year'}`,
      basis: hits ? 'press' : airing ? 'airing' : 'new',
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

const trim = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/* ───────────────────────────────────────────────────────── female-led ───── */

/**
 * Shows with a woman at the top of the bill.
 *
 * From TVmaze's own cast order and its own gender field, never inferred from a
 * name or a poster. Two shapes count, and they are described differently
 * because they are different things:
 *
 *   • the billed lead is a woman
 *   • women are most of the top-billed four, which is an ensemble and is worth
 *     saying as one rather than being collapsed into whoever is billed first
 *
 * A lead who appears as themselves (a presenter) or in a voice role is still
 * recorded and still labelled, because "led by" carries a different weight for
 * a documentary narrator than for a drama lead and the app should not flatten
 * that.
 */
export function femaleLed(shows) {
  const out = [];
  for (const show of shows) {
    const lead = leadOf(show.tvmazeId);
    if (!lead) continue;
    const isLead = lead.gender === 'Female';
    const ensemble = lead.knownGenders >= 2 && lead.women * 2 > lead.knownGenders;
    if (!isLead && !ensemble) continue;

    out.push({
      show,
      score: (isLead ? 6 : 3) + (ensemble ? 2 : 0) + (show.weight ?? 0) / 25,
      why: isLead
        ? `${lead.name} leads it${lead.voice ? ', as a voice role' : lead.self ? ', as herself' : ''}`
        : `${lead.women} of the ${lead.knownGenders} top-billed are women`,
      basis: isLead ? 'lead' : 'ensemble',
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

/* ───────────────────────────────────────────────────────────── queer ───── */

/**
 * Queer stories, in the three tiers lib/representation.js already keeps.
 *
 * The tiers are not a hedge, they are the honest shape of the evidence:
 * hand-checked, recorded by Wikidata as being ABOUT the subject, and carrying
 * the genre tag. Blending them into one list would make the weakest claim
 * look as solid as the strongest.
 */
export function queer(shows, { wide = true } = {}) {
  const out = [];
  for (const show of shows) {
    const rep = getRepresentation(show.tvmazeId, { wide });
    const q = rep?.queer;
    if (!q) continue;
    const tierScore = { checked: 8, about: 5, features: 2 }[q.tier] ?? 0;
    if (!tierScore) continue;
    out.push({
      show,
      score: tierScore + (show.weight ?? 0) / 30,
      why: q.why || (q.tier === 'checked' ? 'Hand-checked'
                   : q.tier === 'about' ? 'Recorded as being about queer lives'
                   : 'Carries the genre tag'),
      basis: q.tier,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

/* ───────────────────────────────────────────────────────── registry ───── */

export const COLLECTIONS = [
  { id: 'buzz',   name: 'Getting buzz', emoji: '🔥',
    blurb: 'What the press is writing about this week, with the headline attached.' },
  { id: 'female', name: 'Female-led', emoji: '👑',
    blurb: "From TVmaze's cast order and gender field, never guessed from a name." },
  { id: 'queer',  name: 'Queer stories', emoji: '🏳️‍🌈',
    blurb: 'Hand-checked first, then shows Wikidata records as being about queer lives.' },
];
