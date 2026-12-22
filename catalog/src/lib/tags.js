/**
 * What a show is LIKE, in words a person would use, and what you make of them.
 *
 * The map in brain.js knows which shows the same people love. That finds the
 * right part of television and then runs out: asked to order shows somebody had
 * already chosen to watch, it did no better than a coin. What separated their
 * loves from their mehs was warmth, cynicism, a lone genius, a period setting.
 * So each show carries up to 25 plain tags, and every rating teaches a weight
 * for each one.
 *
 * 885 shows are tagged by hand (scripts/brain/tags.txt). For the other
 * 10,900 the tags are read from the synopsis and the map by a model trained on
 * those, which is right often enough to help and is trusted less.
 */
let T = null;

export const LABEL = {
  feelings: 'big feelings', warm: 'warm and kind', smart_dialogue: 'sharp dialogue',
  idealistic: 'people trying to do good', medical: 'medical', queer: 'queer characters',
  workplace: 'workplace', woman_lead: 'a woman in the lead', ensemble: 'an ensemble',
  present_day: 'present day', comedy: 'comedy', drama: 'drama', gore: 'gore',
  serialized: 'one long story', glossy: 'glossy', true_story: 'a true story', politics: 'politics',
  dark: 'dark', legal_crime: 'crime and courts', procedural: 'case of the week',
  spy_action: 'spies and action', period: 'a period setting', cynical: 'cynical about people',
  genius_man: 'a lone genius man', broad_comedy: 'broad, silly comedy',
};
export const TAGS = Object.keys(LABEL);

export const useTags = doc => { T = doc; };
export const tagsReady = () => T !== null;

export async function loadTags(url) {
  if (T || !url) return Boolean(T);
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (r.ok) T = await r.json();
  } catch { /* the ranker carries on without them */ }
  return Boolean(T);
}

/** @returns {{ tags:string[], sure:boolean }|null} sure means tagged by hand */
export function tagsOf(show) {
  const id = show?.tvmazeId ?? show;
  const code = T?.hand[id] ?? T?.guess[id];
  if (!code) return null;
  return { tags: [...code].map(c => T.codes[c]), sure: T.hand[id] !== undefined };
}

/** Content worth knowing about before you press play, where somebody noted it. */
export const headsUp = show => T?.notes?.[show?.tvmazeId] || null;

export const VALUE = { loved: 2, fine: 0.5, meh: -1.5 };
/** How many ratings' worth of doubt each tag starts with. */
const K = 4;
/** Stand-in for the average rating until there are enough to have one. */
const BASE = 0.6635;

/**
 * Everything this person has rated, whichever button they used to do it.
 *
 * @returns {Map<string, {value:number, w:number, v:string}>}
 */
export function ratingsOf(p) {
  const out = new Map();
  const put = (k, v, w = 1) => out.set(k, { v, value: VALUE[v], w });
  // "Seen it" says nothing about liking it, so it is worth half an opinion.
  for (const [k, eps] of Object.entries(p?.watched || {})) if (eps?.__all) put(k, 'fine', 0.5);
  // Passing on a poster is not the same as watching and disliking it.
  for (const k of Object.keys(p?.notForMe || {})) put(k, 'meh', 0.5);
  for (const [k, s] of Object.entries(p?.saved || {})) if (s?.loved) put(k, 'loved');
  for (const [k, r] of Object.entries(p?.rated || {})) if (VALUE[r?.v] !== undefined) put(k, r.v);
  return out;
}

/**
 * Learn a weight for every tag. For each one: how far above or below your own
 * average the shows that have it came out, pulled toward zero when there are
 * few of them, plus whatever you said out loud (`nudges`).
 */
export function learnTags(ratings, nudges = {}) {
  const rows = [];
  for (const [key, r] of ratings) {
    const t = tagsOf(Number(key.split(':')[1]));
    if (t) rows.push({ ...r, key, tags: t.tags, w: r.w * (t.sure ? 1 : 0.4) });
  }
  const mass = rows.reduce((a, r) => a + r.w, 0);
  const base = (rows.reduce((a, r) => a + r.w * r.value, 0) + BASE * 3) / (mass + 3);
  const weights = {}, evidence = {};
  for (const tag of TAGS) {
    const has = rows.filter(r => r.tags.includes(tag));
    const n = has.reduce((a, r) => a + r.w, 0);
    weights[tag] = has.reduce((a, r) => a + r.w * (r.value - base), 0) / (n + K) + (nudges[tag] || 0);
    evidence[tag] = { n, loved: 0, fine: 0, meh: 0 };
    for (const r of has) evidence[tag][r.v]++;
  }
  // Weights come from contrast. Someone who has only ever said "loved" has not
  // given any, and leaning on their tags measured worse than not doing so.
  const contrast = Math.min(1, rows.filter(r => r.w >= 0.99 && r.v !== 'loved').length / 8);
  return { base, weights, evidence, n: rows.length, mass, contrast, rows, nudges };
}

/** @returns {{ raw, score, sure, why:[{tag,label,w}] }|null} score runs 0 to 100 */
export function tagScore(show, model) {
  const t = tagsOf(show);
  if (!t || !model) return null;
  const each = t.tags.map(tag => ({ tag, label: LABEL[tag], w: model.weights[tag] || 0 }));
  const lift = each.reduce((a, x) => a + x.w, 0) / Math.sqrt(Math.max(1, each.length));
  return {
    raw: model.base + lift, lift, sure: t.sure,
    score: Math.round(100 * Math.max(0, Math.min(1, (lift + 0.8637) / 1.9006))),
    why: each.sort((a, b) => Math.abs(b.w) - Math.abs(a.w)).slice(0, 3),
  };
}

const said = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
/** "warm and kind, big feelings and medical, which you go for" */
export function sayTags(t) {
  const up = t.why.filter(x => x.w > 0.15).map(x => x.label);
  const down = t.why.filter(x => x.w < -0.15).map(x => x.label);
  if (t.lift >= 0 && up.length) return `${said(up)}, which you go for`;
  if (t.lift < 0 && down.length) return `${said(down)}, which you tend not to like`;
  return null;
}
