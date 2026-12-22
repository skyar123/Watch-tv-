/**
 * State for two people sharing one link.
 *
 * Skylar and Anja each get their own space — their own services, saved shows,
 * episode progress, hidden shows and learned taste — and there is a third mode,
 * Together, for deciding what to watch as a pair.
 *
 * Together is not a third person. It keeps its own list of what you plan to
 * watch together, but for FILTERING it reads from both people: the services are
 * the union (you watch on one screen, so either subscription works), and a show
 * either of you has hidden is hidden, because "not for me" from one half of a
 * sofa is a no.
 *
 * Everything is namespaced under one key so it exports in one piece, and the
 * whole object is what syncs between the two phones.
 */
import { useSyncExternalStore } from 'react';
import { mergeProfile, mergeTombstones } from './merge.js';

export { mergeProfile };

const KEY = 'tonight:v2';
const LEGACY_KEY = 'tonight:v1';

export const TOGETHER = 'together';

/**
 * How much scroll history is worth keeping. The ranker's fatigue term only
 * reads the last day; the cap is a backstop for one very long sitting.
 */
const SEEN_TTL_MS = 24 * 60 * 60 * 1000;
const SEEN_CAP = 800;

/**
 * Add `key` to a seen map and drop what is no longer worth keeping.
 *
 * Exported and pure so the bound can be tested directly. Testing it through
 * the feed only proves that scrolling fast does not record much, which is not
 * the same claim.
 */
export function trimSeen(seen, key, now = Date.now()) {
  const next = { ...seen, [key]: now };
  const keys = Object.keys(next);
  if (keys.length <= SEEN_CAP) return next;

  // Sorting only happens on the swipe that crosses the cap, not on every card.
  const fresh = keys.filter(k => now - next[k] < SEEN_TTL_MS);
  const kept = fresh.length > SEEN_CAP
    ? fresh.sort((a, b) => next[b] - next[a]).slice(0, SEEN_CAP)
    : fresh;
  const out = {};
  for (const k of kept) out[k] = next[k];
  out[key] = now;                           // never drop the one just seen
  return out;
}

const emptyProfile = (name, emoji) => ({
  name,
  emoji,
  services: ['Netflix', 'Hulu', 'Amazon Prime Video'],
  saved: {},        // showKey -> { addedAt, name, poster }
  watched: {},      // showKey -> { [episodeId]: watchedAt }
  notForMe: {},     // showKey -> hiddenAt
  rated: {},        // showKey -> { v: 'loved'|'fine'|'meh', addedAt }
  unseen: {},       // showKey -> when they said they had not seen it
  guesses: [],      // [{ at, hit }] how often the app called a rating first
  seen: {},         // showKey -> lastSeenInFeedAt
  providerLog: {},  // showKey -> [{ at, names[] }]
  moodLog: [],
  taste: { likes: {}, dislikes: {}, explicit: {} },   // see lib/taste.js
  tonight: null,     // what was decided, so tomorrow can ask how it went
  lastAction: null,  // the most recent swipe, so it can be undone
  // Keys deliberately removed, with when. Travels with the profile so the
  // other phone does not helpfully send a deleted save back. See mergeProfile.
  gone: {},
  updatedAt: 0,
});

const randomId = () => Math.random().toString(36).slice(2, 6) + Math.random().toString(36).slice(2, 6);

const EMPTY = {
  version: 2,
  household: null,          // shared id; both phones use the same one to sync
  active: 'p1',
  hideUnavailable: false,
  // 'feed' (one show a screen) or 'grid' (2-up). Kept across reloads because
  // it is a way of using the app, not a transient toggle, and being dropped
  // back into the feed every launch would make the grid feel like a detour.
  feedView: 'feed',
  // Browse one service at a time: a bucket id from lib/services.js, or null for
  // everything. Shared rather than per-profile, because it is a view of the
  // catalogue and not a fact about a person.
  serviceFilter: null,
  /** Which tab the app opens on: 'tonight' to decide, 'feed' to browse. */
  startTab: 'tonight',
  /** Has this phone been asked who is holding it? Per device, never synced. */
  introSeen: false,
  /** Both of you is where the app opens. Set once, so choosing one person sticks. */
  pairFirst: true,
  /** A collection id from lib/collections.js, or null. Not persisted across
      sessions on purpose: buzz is about right now, and reopening the app a
      week later into a stale one would be worse than opening into the feed. */
  collectionFilter: null,
  profiles: {
    p1: emptyProfile('Skylar', '🌙'),
    p2: emptyProfile('Anja', '✨'),
    [TOGETHER]: emptyProfile('Together', '🛋️'),
  },
  lastSyncAt: 0,
  updatedAt: 0,
};

/**
 * v1 stored one unnamed person's data at the top level. Fold it into the first
 * profile rather than dropping it — that data is someone's watch history.
 */
function migrate(v1) {
  const next = structuredClone(EMPTY);
  next.profiles.p1 = {
    ...next.profiles.p1,
    services: v1.services || next.profiles.p1.services,
    saved: v1.saved || {},
    watched: v1.watched || {},
    notForMe: v1.notForMe || {},
    seen: v1.seen || {},
    gone: v1.gone || {},
    providerLog: v1.providerLog || {},
    moodLog: v1.moodLog || [],
  };
  next.hideUnavailable = Boolean(v1.hideUnavailable);
  next.migratedFrom = 'v1';
  return next;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Merge against EMPTY so a profile added in a later version appears.
      return {
        ...EMPTY, ...parsed,
        ...(parsed.pairFirst ? {} : { active: TOGETHER, pairFirst: true }),
        profiles: { ...EMPTY.profiles, ...(parsed.profiles || {}) },
      };
    }
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) return migrate(JSON.parse(legacy));
  } catch { /* private mode, or corrupt; start clean rather than crash */ }
  return structuredClone(EMPTY);
}

let state = load();
const listeners = new Set();

function commit(next) {
  state = { ...next, updatedAt: Date.now() };
  cachedFor = null;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* full or blocked */ }
  listeners.forEach(l => l());
}

/** Write into one profile, stamping it so sync can resolve by recency. */
function patchProfile(id, patch) {
  const cur = state.profiles[id];
  if (!cur) return;
  commit({
    ...state,
    profiles: { ...state.profiles, [id]: { ...cur, ...patch, updatedAt: Date.now() } },
  });
}

export function subscribe(l) { listeners.add(l); return () => listeners.delete(l); }
export function getRaw() { return state; }

const mergeMaps = (a = {}, b = {}) => ({ ...a, ...b });

/**
 * The shape every screen reads. Keeping the v1 field names means the screens
 * did not have to learn about profiles at all.
 */
export function view(s = state) {
  const id = s.active;
  const me = s.profiles[id] || s.profiles.p1;
  const people = Object.entries(s.profiles).filter(([k]) => k !== TOGETHER);

  if (id !== TOGETHER) {
    return {
      ...me,
      profileId: id,
      isTogether: false,
      profiles: s.profiles,
      household: s.household,
      hideUnavailable: s.hideUnavailable,
      feedView: s.feedView || 'feed',
      startTab: s.startTab || 'tonight',
      serviceFilter: s.serviceFilter ?? null,
      collectionFilter: s.collectionFilter ?? null,
      introSeen: Boolean(s.introSeen),
      lastSyncAt: s.lastSyncAt,
      // Who else is on this link, for the Together copy.
      others: people.filter(([k]) => k !== id).map(([k, p]) => ({ id: k, ...p })),
    };
  }

  // Together: own lists, but both people's filters.
  const tog = s.profiles[TOGETHER];
  return {
    ...tog,
    profileId: TOGETHER,
    isTogether: true,
    profiles: s.profiles,
    household: s.household,
    hideUnavailable: s.hideUnavailable,
    startTab: s.startTab || 'tonight',
    feedView: s.feedView || 'feed',
    serviceFilter: s.serviceFilter ?? null,
    collectionFilter: s.collectionFilter ?? null,
    introSeen: Boolean(s.introSeen),
    lastSyncAt: s.lastSyncAt,
    others: people.map(([k, p]) => ({ id: k, ...p })),
    // Union: you watch together on one screen, so either subscription works.
    services: [...new Set(people.flatMap(([, p]) => p.services))],
    // A no from either half of the sofa is a no.
    notForMe: people.reduce((a, [, p]) => mergeMaps(a, p.notForMe), { ...tog.notForMe }),
    // Anything either of you has already seen counts as seen together.
    watched: people.reduce((a, [, p]) => mergeMaps(a, p.watched), { ...tog.watched }),
    savedByEither: people.reduce((a, [, p]) => mergeMaps(a, p.saved), {}),
  };
}

/**
 * useSyncExternalStore compares snapshots by identity. view() builds a fresh
 * object every call, so returning it directly made React see a change on every
 * render and loop until it threw "maximum update depth exceeded". The snapshot
 * is therefore memoised against the state object it was derived from, and only
 * recomputed when a commit actually replaces that object.
 */
let cachedView = null;
let cachedFor = null;
function snapshot() {
  if (cachedFor !== state) { cachedFor = state; cachedView = view(state); }
  return cachedView;
}

const SERVER_VIEW = view(EMPTY);
const serverSnapshot = () => SERVER_VIEW;

export function useStore() {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

// ───────────────────────────────────────────────────────────────── mutations
/**
 * Mark a key as deliberately removed, so the other phone does not send it back.
 *
 * Every real deletion has to go through this. A key that disappears without a
 * tombstone is indistinguishable from a key the other phone has not seen yet,
 * and the merge will restore it on the next sync.
 */
function tombstone(profile, ...keys) {
  const now = Date.now();
  const gone = { ...(profile.gone || {}) };
  for (const k of keys) if (k) gone[k] = now;
  return mergeTombstones(gone, {});
}

/**
 * Everything known about one person: what they said alone, and what the two of
 * you said together. A show you both rated from the sofa teaches both of you.
 */
export function mind(p, s = state) {
  const t = s.profiles[TOGETHER];
  if (!p || !t || p === t) return p;
  const over = k => ({ ...(t[k] || {}), ...(p[k] || {}) });
  return { ...p, saved: over('saved'), watched: over('watched'), rated: over('rated'),
           notForMe: over('notForMe'), unseen: over('unseen') };
}
/** Whoever is watching, as one mind: both of you at once in Together. */
export function minds(s = state) {
  const ids = s.active === TOGETHER ? ['p1', 'p2'] : [s.active];
  return ids.map(id => ({ id, ...mind(s.profiles[id], s) }));
}
/** The pair as a single rater, for the rating round. */
export function pairMind(s = state) {
  const [a, b, t] = ['p1', 'p2', TOGETHER].map(id => s.profiles[id]);
  const all = k => ({ ...(a[k] || {}), ...(b[k] || {}), ...(t[k] || {}) });
  return { ...t, saved: all('saved'), watched: all('watched'), rated: all('rated'),
           notForMe: all('notForMe'), unseen: all('unseen'),
           taste: { ...t.taste, tags: { ...(a.taste?.tags || {}), ...(b.taste?.tags || {}), ...(t.taste?.tags || {}) } } };
}

export const actions = {
  switchProfile(id) {
    if (!state.profiles[id]) return;
    commit({ ...state, active: id });
  },
  renameProfile(id, name, emoji) {
    patchProfile(id, { name: name.slice(0, 24), ...(emoji ? { emoji } : {}) });
  },

  save(show, { viaSwipe = false } = {}) {
    const id = state.active;
    const p = state.profiles[id];
    patchProfile(id, {
      saved: { ...p.saved,
        [show.key]: { addedAt: Date.now(), name: show.name, poster: show.poster, viaSwipe } },
      lastAction: { kind: 'save', key: show.key, name: show.name, at: Date.now() },
    });
  },
  unsave(key) {
    const id = state.active;
    const p = state.profiles[id];
    const saved = { ...p.saved };
    delete saved[key];
    patchProfile(id, { saved, gone: tombstone(p, key) });
  },
  toggleSave(show) {
    state.profiles[state.active].saved[show.key] ? actions.unsave(show.key) : actions.save(show);
  },

  /**
   * One tap, gone from every list — for the person who tapped it. In Together
   * it hides for the pair only; neither person's own feed is edited on their
   * behalf, because that is their call to make.
   */
  notForMe(show) {
    const id = state.active;
    const p = state.profiles[id];
    const saved = { ...p.saved };
    const wasSaved = saved[show.key];
    delete saved[show.key];
    patchProfile(id, {
      saved,
      // The save is gone on purpose, so it must not come back from the other
      // phone. The hide itself needs no tombstone: it is an addition.
      gone: tombstone(p, wasSaved ? show.key : null),
      notForMe: { ...p.notForMe, [show.key]: Date.now() },
      // Enough to put things back exactly as they were, including a save the
      // hide displaced. Swiping is fast and a mis-flick must not cost anything.
      lastAction: { kind: 'hide', key: show.key, name: show.name, at: Date.now(), wasSaved },
    });
  },

  /** Reverse the last swipe. */
  undoLast() {
    const id = state.active;
    const p = state.profiles[id];
    const last = p.lastAction;
    if (!last) return null;
    if (last.kind === 'rated') {
      const back = {};
      for (const [k, v] of Object.entries(last.was)) {
        back[k] = { ...p[k] };
        if (v === undefined) delete back[k][last.key]; else back[k][last.key] = v;
      }
      patchProfile(id, { ...back, lastAction: null, gone: last.was.watched ? p.gone : tombstone(p, last.key) });
    } else if (last.kind === 'seen' || last.kind === 'loved') {
      // These write a watched record and sometimes a save. The old undo only
      // knew hides, so undoing "Seen it" said it worked and changed nothing.
      const watched = { ...p.watched }, saved = { ...p.saved };
      if (last.wasWatched) watched[last.key] = last.wasWatched; else delete watched[last.key];
      if (last.wasSaved) saved[last.key] = last.wasSaved; else delete saved[last.key];
      patchProfile(id, { watched, saved, lastAction: null,
        gone: last.wasWatched || last.wasSaved ? p.gone : tombstone(p, last.key) });
    } else if (last.kind === 'save') {
      const saved = { ...p.saved };
      delete saved[last.key];
      patchProfile(id, { saved, lastAction: null });
    } else {
      const n = { ...p.notForMe };
      delete n[last.key];
      const saved = { ...p.saved };
      if (last.wasSaved) saved[last.key] = last.wasSaved;
      patchProfile(id, { notForMe: n, saved, lastAction: null });
    }
    return last;
  },
  clearLastAction() {
    if (state.profiles[state.active]?.lastAction) patchProfile(state.active, { lastAction: null });
  },
  unhide(key) {
    const id = state.active;
    const p = state.profiles[id];
    const n = { ...p.notForMe };
    delete n[key];
    patchProfile(id, { notForMe: n, gone: tombstone(p, key) });
  },

  /**
   * "I have seen all of this", without needing the episode list.
   *
   * Telling the app what you have already watched is the fastest way to teach
   * it, and demanding 62 episode taps — or 62 API calls — to record one fact
   * would make that the slowest. The __all sentinel records the fact; episode
   * detail can still be filled in later and simply replaces it.
   */
  declareFinished(show, { loved = false, on = true } = {}) {
    const id = state.active;
    const p = state.profiles[id];
    const watched = { ...p.watched };
    if (on) watched[show.key] = { ...(watched[show.key] || {}), __all: Date.now() };
    else {
      const forShow = { ...(watched[show.key] || {}) };
      delete forShow.__all;
      if (Object.keys(forShow).length) watched[show.key] = forShow; else delete watched[show.key];
    }
    const graves = on ? p.gone : tombstone(p, show.key);
    const saved = { ...p.saved };
    if (on && loved) {
      saved[show.key] = { addedAt: Date.now(), name: show.name, poster: show.poster, loved: true };
    }
    patchProfile(id, { watched, saved, gone: graves,
      lastAction: on
        ? { kind: loved ? 'loved' : 'seen', key: show.key, name: show.name, at: Date.now(),
            wasWatched: p.watched[show.key], wasSaved: p.saved[show.key] }
        : p.lastAction });
  },

  /** Teach the OTHER person's profile without switching to it. */
  teachProfile(profileId, show, verdict) {
    const p = state.profiles[profileId];
    if (!p) return;
    const watched = { ...p.watched };
    const saved = { ...p.saved };
    const notForMe = { ...p.notForMe };
    delete watched[show.key]; delete saved[show.key]; delete notForMe[show.key];
    // teachProfile clears all three and then re-adds per verdict, so a
    // tombstone is written either way and the re-add simply outlives it.
    const graves = tombstone(p, show.key);

    // 'clear' falls through having deleted all three, which is the toggle-off.
    if (verdict === 'loved' || verdict === 'seen') {
      watched[show.key] = { __all: Date.now() };
      if (verdict === 'loved') {
        saved[show.key] = { addedAt: Date.now(), name: show.name, poster: show.poster, loved: true };
      }
    } else if (verdict === 'nope') {
      notForMe[show.key] = Date.now();
    }
    commit({ ...state, profiles: { ...state.profiles,
      [profileId]: { ...p, watched, saved, notForMe, gone: graves, updatedAt: Date.now() } } });
  },

  markWatched(showKey, episodeId, on = true) {
    const id = state.active;
    const p = state.profiles[id];
    const forShow = { ...(p.watched[showKey] || {}) };
    if (on) forShow[episodeId] = Date.now(); else delete forShow[episodeId];
    patchProfile(id, { watched: { ...p.watched, [showKey]: forShow } });
  },
  markThrough(showKey, episodes, episode) {
    const id = state.active;
    const p = state.profiles[id];
    const forShow = { ...(p.watched[showKey] || {}) };
    const at = Date.now();
    for (const e of episodes) {
      const before = e.season < episode.season ||
                     (e.season === episode.season && e.number <= episode.number);
      if (before) forShow[e.id] = forShow[e.id] || at;
    }
    patchProfile(id, { watched: { ...p.watched, [showKey]: forShow } });
  },
  clearShowProgress(showKey) {
    const id = state.active;
    const w = { ...state.profiles[id].watched };
    delete w[showKey];
    patchProfile(id, { watched: w });
  },

  setServices(list) { patchProfile(state.active, { services: list }); },
  setHideUnavailable(v) { commit({ ...state, hideUnavailable: Boolean(v) }); },
  setFeedView(v) { commit({ ...state, feedView: v === 'grid' ? 'grid' : 'feed' }); },
  setStartTab(v) { commit({ ...state, startTab: v === 'feed' ? 'feed' : 'tonight' }); },

  /** Decided. Kept until you say how it was, which is the best lesson there is. */
  decideOn(show) {
    patchProfile(state.active, { tonight: {
      key: show.key, name: show.name, poster: show.poster, at: Date.now() } });
  },
  /**
   * An honest rating, in three words. "Loved" and "fine" also count as seen;
   * "meh" is a real opinion, so it is kept apart from swiping a poster away.
   */
  rate(id, show, v, { hit = null, at = Date.now(), undoable = false } = {}) {
    const p = state.profiles[id];
    if (!p) return;
    const saved = { ...p.saved }, notForMe = { ...p.notForMe }, unseen = { ...p.unseen };
    delete notForMe[show.key]; delete unseen[show.key];
    if (v === 'loved') saved[show.key] = { addedAt: at, name: show.name, poster: show.poster, loved: true };
    else delete saved[show.key];
    const gone = { ...(p.gone || {}) };
    // Changing your mind has to beat the other phone's copy of the old answer.
    if (p.saved[show.key] || p.notForMe[show.key]) gone[show.key] = at - 1;
    commit({ ...state, profiles: { ...state.profiles, [id]: { ...p, saved, notForMe, unseen, gone,
      watched: { ...p.watched, [show.key]: { ...(p.watched[show.key] || {}), __all: at } },
      rated: { ...p.rated, [show.key]: { v, addedAt: at } },
      guesses: hit === null ? p.guesses || [] : [...(p.guesses || []), { at, hit }].slice(-200),
      ...(undoable ? { lastAction: { kind: 'rated', key: show.key, name: show.name, v, at: Date.now(),
        was: Object.fromEntries(['saved', 'watched', 'rated', 'notForMe', 'unseen'].map(k => [k, p[k]?.[show.key]])) } } : {}),
      updatedAt: Date.now() } } });
  },
  /** Put one profile's answer to one show back exactly as it was. */
  restoreProfile(id, before) {
    commit({ ...state, profiles: { ...state.profiles, [id]: { ...before, updatedAt: Date.now() } } });
  },
  notSeen(id, show, { want = false } = {}) {
    const p = state.profiles[id];
    if (!p) return;
    commit({ ...state, profiles: { ...state.profiles, [id]: { ...p,
      unseen: { ...p.unseen, [show.key]: Date.now() },
      saved: want ? { ...p.saved, [show.key]: { addedAt: Date.now(), name: show.name, poster: show.poster } } : p.saved,
      updatedAt: Date.now() } } });
  },
  /** Louder or quieter for one tag, by hand. */
  nudgeTag(id, tag, by) {
    const p = state.profiles[id];
    const tags = { ...(p.taste?.tags || {}) };
    tags[tag] = Math.round(Math.max(-1, Math.min(1, (tags[tag] || 0) + by)) * 100) / 100;
    commit({ ...state, profiles: { ...state.profiles, [id]: { ...p, taste: { ...p.taste, tags }, updatedAt: Date.now() } } });
  },
  /**
   * Write an imported taste into one or more profiles. Anything already said on
   * this phone wins: the import is a starting point, not a correction.
   */
  importTaste(who, t, showsById) {
    const profiles = { ...state.profiles };
    for (const id of who) {
      const p = profiles[id];
      if (!p) continue;
      const n = { ...p, saved: { ...p.saved }, watched: { ...p.watched }, rated: { ...p.rated },
                  services: t.s.length ? t.s : p.services,
                  taste: { ...p.taste, tags: { ...t.n, ...(p.taste?.tags || {}) }, englishOnly: t.en } };
      const known = k => p.rated?.[k] || p.saved?.[k]?.loved || p.notForMe?.[k];
      for (const [list, v] of [[t.l, 'loved'], [t.f, 'fine'], [t.m, 'meh']]) {
        for (const i of list) {
          const s = showsById.get(i);
          if (!s || known(s.key)) continue;
          n.rated[s.key] = { v, addedAt: t.at };
          n.watched[s.key] = { ...(n.watched[s.key] || {}), __all: t.at };
          if (v === 'loved') n.saved[s.key] = { addedAt: t.at, name: s.name, poster: s.poster, loved: true };
        }
      }
      for (const i of t.w) {
        const s = showsById.get(i);
        if (s && !n.saved[s.key] && !known(s.key)) n.saved[s.key] = { addedAt: t.at, name: s.name, poster: s.poster };
      }
      profiles[id] = { ...n, updatedAt: Date.now() };
    }
    commit({ ...state, profiles });
  },

  /** Loved what you have seen of it, without claiming to have finished it. */
  loveSoFar(show) {
    const id = state.active;
    const p = state.profiles[id];
    patchProfile(id, { saved: { ...p.saved,
      [show.key]: { addedAt: Date.now(), name: show.name, poster: show.poster, loved: true } } });
  },
  clearTonight() { patchProfile(state.active, { tonight: null }); },
  setServiceFilter(id) { commit({ ...state, serviceFilter: id || null }); },
  setCollectionFilter(id) { commit({ ...state, collectionFilter: id || null }); },
  markIntroSeen() { commit({ ...state, introSeen: true }); },
  /**
   * Remember that a card went past, and forget it again.
   *
   * This is bounded on purpose. The feed used to hand over 457 shows, so an
   * unbounded map of everything scrolled past was a few hundred entries. It now
   * hands over 32,138, and this runs on every card: an uncapped map means every
   * swipe copies a map that grows all session (quadratic), then a megabyte of
   * timestamps in localStorage that also has to sync.
   *
   * Nothing downstream wants more than that anyway. The ranker's fatigue term
   * only looks at the last 24 hours, so entries past that window are dead
   * weight, and the cap is a backstop for one very long sitting.
   */
  markSeen(key) {
    const id = state.active;
    const p = state.profiles[id];
    if (p.seen[key] && Date.now() - p.seen[key] < 60000) return;   // do not thrash storage

    patchProfile(id, { seen: trimSeen(p.seen, key) });
  },
  logMood(mood, pickedKey) {
    const id = state.active;
    const p = state.profiles[id];
    patchProfile(id, { moodLog: [...p.moodLog.slice(-99), { at: Date.now(), mood, pickedKey }] });
  },

  /** Explicit taste switches, set by hand in Settings. */
  setExplicitTaste(patch) {
    const id = state.active;
    const p = state.profiles[id];
    patchProfile(id, { taste: { ...p.taste, explicit: { ...p.taste.explicit, ...patch } } });
  },

  logProviders(showKey, names) {
    const id = state.active;
    const p = state.profiles[id];
    const log = p.providerLog[showKey] || [];
    const last = log[log.length - 1];
    const same = last && last.names.length === names.length &&
                 last.names.every((n, i) => n === names[i]);
    if (same) return null;
    const entry = { at: Date.now(), names: [...names] };
    patchProfile(id, { providerLog: { ...p.providerLog, [showKey]: [...log, entry].slice(-12) } });
    return last ? { from: last.names, to: names, since: last.at } : null;
  },

  // ── household sync ───────────────────────────────────────────────────────
  ensureHousehold() {
    if (state.household) return state.household;
    const h = randomId();
    commit({ ...state, household: h });
    return h;
  },
  setHousehold(code) {
    commit({ ...state, household: String(code).trim().toLowerCase().slice(0, 24) || null });
  },
  /** Replace one profile wholesale, used when a pull brings in the other phone's copy. */
  applyRemoteProfile(id, profile) {
    const cur = state.profiles[id];
    if (!cur) { commit({ ...state, profiles: { ...state.profiles, [id]: profile } }); return true; }
    const merged = mergeProfile(cur, profile);
    if (merged === cur) return false;
    commit({ ...state, profiles: { ...state.profiles, [id]: merged } });
    return true;
  },
  noteSync(at = Date.now()) { commit({ ...state, lastSyncAt: at }); },

  importAll(obj) {
    if (obj?.version === 2) commit({ ...EMPTY, ...obj });
    else if (obj?.version === 1) commit(migrate(obj));
  },
  reset() { commit(structuredClone(EMPTY)); },
};

/** Provider changes across saved shows: what gained a service, what lost one. */
export function providerChanges(v) {
  const out = [];
  for (const [key, log] of Object.entries(v.providerLog || {})) {
    if (log.length < 2) continue;
    const prev = log[log.length - 2], now = log[log.length - 1];
    const lost = prev.names.filter(n => !now.names.includes(n));
    const gained = now.names.filter(n => !prev.names.includes(n));
    if (!lost.length && !gained.length) continue;
    out.push({ key, name: v.saved[key]?.name || key, at: now.at, lost, gained,
               nowOn: now.names, saved: Boolean(v.saved[key]) });
  }
  return out.sort((a, b) => b.at - a.at);
}

export const watchedSet = (v, key) => new Set(Object.keys(v.watched?.[key] || {}).map(Number));
