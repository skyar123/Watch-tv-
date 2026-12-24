/**
 * Merging two copies of one person's lists.
 *
 * In its own file, with no React and no storage, because both ends need the
 * same rules: the phones when they pull, and netlify/functions/household.js
 * when they push. The server used to keep whichever whole copy was newer, which
 * threw away the very saves the phones were so careful to keep.
 */
/**
 * Merge two copies of one profile, key by key.
 *
 * WHY THIS IS NOT LAST-WRITE-WINS ANY MORE.
 *
 * It was, on the reasoning that each profile is edited on one phone. That is
 * true of Skylar's profile and Anja's profile and completely false of Together,
 * which is the whole point of Together: it is the list both of them add to. So
 * the case the app exists for was the one case the merge got wrong. If Skylar
 * saved The Bear to Together and Anja saved Heartstopper a minute later, the
 * next sync kept whichever profile had the newer `updatedAt` and the other
 * save was gone, silently, with no way to notice or undo.
 *
 * Saved shows, watched episodes, hidden shows and seen timestamps are all maps
 * keyed by show, so they merge per key and nothing is lost by adding.
 *
 * REMOVALS ARE THE HARD PART, and they need tombstones. A plain key union
 * cannot tell "Anja has not seen this save yet" from "Skylar deleted it", so
 * every unsave would come back from the other phone on the next sync, which is
 * its own kind of maddening. So an explicit removal writes the key and the time
 * into `gone`, that travels with the profile, and a removal beats an entry
 * older than it. Tombstones are capped and expire, because they are only needed
 * until both phones have seen them.
 */
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TOMBSTONE_CAP = 400;

/** When did this entry happen? Every map here stores a time in some shape. */
export const entryTime = (v) => {
  if (typeof v === 'number') return v;                       // notForMe, seen
  if (v && typeof v === 'object') {
    if (typeof v.addedAt === 'number') return v.addedAt;     // saved
    const times = Object.values(v).filter(x => typeof x === 'number');
    if (times.length) return Math.max(...times);             // watched: { epId: at }
  }
  return 0;
};

function mergeMapField(mine, theirs, gone) {
  const out = { ...(mine || {}) };
  let changed = false;
  for (const [k, v] of Object.entries(theirs || {})) {
    const mineHas = Object.prototype.hasOwnProperty.call(out, k);
    // A watched map is itself per-episode, so union it rather than pick one.
    if (mineHas && v && typeof v === 'object' && typeof v.addedAt !== 'number'
        && out[k] && typeof out[k] === 'object') {
      const before = Object.keys(out[k]).length;
      const union = { ...v, ...out[k] };
      if (Object.keys(union).length !== before) { out[k] = union; changed = true; }
      continue;
    }
    if (!mineHas || entryTime(v) > entryTime(out[k])) {
      if (!mineHas || JSON.stringify(out[k]) !== JSON.stringify(v)) changed = true;
      out[k] = v;
    }
  }
  // Anything a removal outlives goes.
  for (const [k, at] of Object.entries(gone || {})) {
    if (Object.prototype.hasOwnProperty.call(out, k) && at > entryTime(out[k])) {
      delete out[k]; changed = true;
    }
  }
  return changed ? out : (mine || {});
}

export function mergeTombstones(a = {}, b = {}) {
  const now = Date.now();
  const all = { ...a };
  for (const [k, at] of Object.entries(b)) if (!(all[k] >= at)) all[k] = at;
  const fresh = Object.entries(all).filter(([, at]) => now - at < TOMBSTONE_TTL_MS);
  if (fresh.length <= TOMBSTONE_CAP) return Object.fromEntries(fresh);
  return Object.fromEntries(fresh.sort((x, y) => y[1] - x[1]).slice(0, TOMBSTONE_CAP));
}

/** Single values with nothing to union, so the later writer has them. */
const FOLLOWS = ['name', 'emoji', 'services', 'taste', 'providerLog', 'moodLog', 'tonight'];

export function mergeProfile(mine, theirs) {
  if (!theirs) return mine;
  const gone = mergeTombstones(mine.gone, theirs.gone);
  const next = {
    ...mine,
    // Scalars follow whoever wrote last: a name or a service list is a single
    // value and there is nothing to union.
    ...((theirs.updatedAt || 0) > (mine.updatedAt || 0)
      ? Object.fromEntries(FOLLOWS.filter(k => theirs[k] !== undefined).map(k => [k, theirs[k]]))
      : {}),
    saved: mergeMapField(mine.saved, theirs.saved, gone),
    watched: mergeMapField(mine.watched, theirs.watched, gone),
    rated: mergeMapField(mine.rated, theirs.rated, gone),
    notForMe: mergeMapField(mine.notForMe, theirs.notForMe, gone),
    seen: mergeMapField(mine.seen, theirs.seen, gone),
    gone,
    updatedAt: Math.max(mine.updatedAt || 0, theirs.updatedAt || 0),
  };
  // Nothing actually moved: say so, so the sync can report honestly.
  const same = ['saved', 'watched', 'notForMe', 'seen'].every(k => next[k] === mine[k]) &&
    JSON.stringify(next.rated) === JSON.stringify(mine.rated || {}) &&
    JSON.stringify(gone) === JSON.stringify(mine.gone || {}) &&
    next.updatedAt === (mine.updatedAt || 0);
  return same ? mine : next;
}
