/**
 * Follow a person, not just a show.
 *
 * "If I like a show or a person in a show I want to follow its parallels" is
 * the thing a catalogue is uniquely good at and a streaming service is
 * deliberately bad at: Netflix will not tell you that the person who made the
 * thing you loved also made four others, because three of them are on Hulu.
 *
 * The data is real and already verified for lib/kinship.js, which uses the same
 * endpoints to compute the ranker's "made by" term:
 *
 *   /shows/{id}?embed[]=cast  cast in billing order, each with a person id,
 *                             a character, and a gender on the person
 *   /shows/{id}/crew          Creator, Executive Producer and the rest, with
 *                             person ids
 *   /people/{id}/castcredits?embed=show   everything they acted in
 *   /people/{id}/crewcredits?embed=show   everything they made
 *
 * The difference from kinship is direction and purpose. Kinship walks outward
 * from what you finished to score candidates, quietly. This is for reading:
 * you tap a name and see what else they did, with the role named, because
 * "created Dark" and "was in one episode of Dark" are not the same claim.
 */
import { getJSON } from './api.js';
import { toShow } from './tvmaze.js';

const BASE = 'https://api.tvmaze.com';

/**
 * Roles worth putting on a card, in the order they should appear.
 *
 * TVmaze's crew list runs to dozens of entries per show, most of them
 * production staff nobody follows. These are the ones where knowing the name
 * tells you something about what the show is like.
 */
const CREW_RANK = {
  Creator: 0,
  'Co-Creator': 1,
  Developer: 2,
  Writer: 3,
  'Co-Executive Producer': 9,
  'Executive Producer': 8,
  Director: 4,
  Composer: 6,
  'Executive Story Editor': 7,
};
const KEEP_CREW = new Set(Object.keys(CREW_RANK));

/**
 * Who made this show and who is in it.
 *
 * @returns {{cast:Array, crew:Array, meta:object}}
 */
export async function peopleFor(tvmazeId) {
  const [castRes, crewRes] = await Promise.all([
    getJSON(`${BASE}/shows/${tvmazeId}?embed[]=cast`).catch(() => null),
    getJSON(`${BASE}/shows/${tvmazeId}/crew`).catch(() => null),
  ]);

  const rawCast = castRes?.data?._embedded?.cast || [];
  const seenPerson = new Set();
  const cast = [];
  for (const c of rawCast) {
    if (!c.person?.id || seenPerson.has(c.person.id)) continue;
    seenPerson.add(c.person.id);
    cast.push({
      id: c.person.id,
      name: c.person.name,
      image: c.person.image?.medium || null,
      gender: c.person.gender || null,
      character: c.character?.name || null,
      // A presenter playing themselves and a voice role are both real, and
      // both mean something different from "starred in".
      self: Boolean(c.self),
      voice: Boolean(c.voice),
      kind: 'cast',
    });
  }

  const byPerson = new Map();
  for (const c of crewRes?.data || []) {
    if (!c.person?.id || !KEEP_CREW.has(c.type)) continue;
    const prev = byPerson.get(c.person.id);
    // One person can be Creator AND Executive Producer. Keep the role that
    // says the most, which is the one ranked first.
    if (prev && CREW_RANK[prev.role] <= CREW_RANK[c.type]) continue;
    byPerson.set(c.person.id, {
      id: c.person.id,
      name: c.person.name,
      image: c.person.image?.medium || null,
      gender: c.person.gender || null,
      role: c.type,
      kind: 'crew',
    });
  }
  const crew = [...byPerson.values()].sort((a, b) => CREW_RANK[a.role] - CREW_RANK[b.role]);

  return {
    cast, crew,
    meta: { cast: castRes?.meta, crew: crewRes?.meta,
            ok: Boolean(castRes || crewRes) },
  };
}

/**
 * Everything else one person did, newest first, with the role named.
 *
 * Both credit types are fetched because the interesting people do both: the
 * person who created the thing you loved often wrote three episodes of
 * something else and acted in a fourth.
 */
export async function creditsFor(personId) {
  const [crew, cast] = await Promise.all([
    getJSON(`${BASE}/people/${personId}/crewcredits?embed=show`).catch(() => null),
    getJSON(`${BASE}/people/${personId}/castcredits?embed=show`).catch(() => null),
  ]);

  /** show id -> the single most telling thing this person did on it. */
  const byShow = new Map();
  /**
   * Every credit is converted with toShow, the same function the feed and
   * search use, rather than being hand-assembled here.
   *
   * Hand-assembling it was a bug: the object had a name and a poster and no
   * `status`, and opening one from a person's page crashed the detail sheet on
   * `show.status.key`. The credits endpoint embeds the complete TVmaze record,
   * so there is no reason to build a lesser one, and anything downstream that
   * expects a show now gets a show.
   */
  const add = (raw, role, rank) => {
    if (!raw?.id) return;
    const prev = byShow.get(raw.id);
    if (prev && prev.rank <= rank) return;
    byShow.set(raw.id, {
      ...toShow(raw),
      year: raw.premiered ? +String(raw.premiered).slice(0, 4) : null,
      role, rank,
    });
  };

  for (const c of crew?.data || []) {
    if (!KEEP_CREW.has(c.type)) continue;
    add(c._embedded?.show, c.type, CREW_RANK[c.type]);
  }
  for (const c of cast?.data || []) {
    add(c._embedded?.show, 'Cast', 20);
  }

  const credits = [...byShow.values()].sort((a, b) => {
    // Creators before cast, then newest, then most watched. A person's own
    // shows are what you came for; a guest spot is the long tail.
    if (a.rank !== b.rank && (a.rank < 10) !== (b.rank < 10)) return a.rank - b.rank;
    return (b.year ?? 0) - (a.year ?? 0) || (b.weight ?? 0) - (a.weight ?? 0);
  });

  return { credits, meta: crew?.meta || cast?.meta, ok: Boolean(crew || cast) };
}

/** "Created Dark and 1899" / "Was in four of these". */
export function sayRole(role) {
  return { Creator: 'Created', 'Co-Creator': 'Co-created', Developer: 'Developed',
           Writer: 'Wrote for', Director: 'Directed', Composer: 'Scored',
           'Executive Producer': 'Executive produced',
           'Co-Executive Producer': 'Co-executive produced',
           'Executive Story Editor': 'Story editor on',
           Cast: 'Was in' }[role] || role;
}
