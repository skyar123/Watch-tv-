/** Learning from ratings: the weights, the guesses, the round, the private link. Everyone here is made up. */
import { readFileSync } from 'node:fs';
import { hydrate } from '../src/lib/catalogue.js';
import { useTags, tagsOf, learnTags, ratingsOf, tagScore, TAGS, VALUE } from '../src/lib/tags.js';
import { askable, nextToAsk, guess, cutoffs, selfTest, changes } from '../src/lib/learn.js';
import { encode, decode, fromFile } from '../src/lib/tasteLink.js';
import { parseBrain } from '../src/lib/brain.js';
import { useVotes } from '../src/lib/votes.js';
import { mergeProfile } from '../src/lib/merge.js';

let bad = 0;
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };
const json = p => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const man = json('public/brain-manifest.json');
const bin = readFileSync(new URL(`../public${man.vectors}`, import.meta.url));
parseBrain(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length), json(`public${man.facts}`));
useVotes(json('public/imdb-votes.json').votes);
const doc = json(`public${man.tags}`); useTags(doc);
const all = [...json('public/catalogue-core.json').shows, ...json('public/catalogue.json').shows].map(hydrate);
const byId = new Map(all.map(s => [s.tvmazeId, s]));

check('hand tags for 800 or more shows, read tags for 10,000 or more', Object.keys(doc.hand).length >= 800 && Object.keys(doc.guess).length >= 1e4);
check('every tag code is a known tag', Object.values(doc.codes).every(t => TAGS.includes(t)) && Object.keys(doc.codes).length === TAGS.length);

{ // the arithmetic, on a case small enough to do by hand
  useTags({ codes: { a: 'warm', b: 'cynical' }, hand: { 1: 'a', 2: 'a', 3: 'b' }, guess: {} });
  const r = new Map([['x:1', { v: 'loved', value: 2, w: 1 }], ['x:2', { v: 'loved', value: 2, w: 1 }], ['x:3', { v: 'meh', value: -1.5, w: 1 }]]);
  const m = learnTags(r, { warm: 0.15 }), base = (2.5 + 0.6635 * 3) / 6;
  check('weights are the average gap, shrunk, plus what you said',
    Math.abs(m.weights.warm - (2 * (2 - base) / 6 + 0.15)) < 1e-9 && Math.abs(m.weights.cynical - (-1.5 - base) / 5) < 1e-9);
  useTags(doc);
}

const cands = askable(all);
check('enough well known shows to ask about', cands.length > 350, `${cands.length}`);
/* Someone with a clear, hidden taste and some inconsistency. */
let seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const LOVE = { warm: 1.3, medical: 1, feelings: 0.8, cynical: -1.4, spy_action: -1.1, dark: -0.6 };
const truth = s => { const t = tagsOf(s).tags; return t.reduce((a, x) => a + (LOVE[x] || 0), 0) / Math.sqrt(t.length) + (rnd() - 0.5) * 0.3; };
const say = s => { const x = truth(s); return x > 0.35 ? 'loved' : x > -0.2 ? 'fine' : 'meh'; };
function play(n, choose) {
  const p = { rated: {}, saved: {}, watched: {}, notForMe: {} }, loves = []; let hits = [];
  for (let i = 0; i < n; i++) {
    const m = learnTags(ratingsOf(p));
    const s = choose(m, new Set(Object.keys(p.rated)), loves);
    const v = say(s), g = guess(s, m, cutoffs(m));
    hits.push(g.v === v); p.rated[s.key] = { v, addedAt: i + 1 }; if (v === 'loved') loves.push(s);
  }
  return { p, hits };
}
const { p, hits } = play(60, (m, skip, loves) => nextToAsk(cands, m, { skip, loves, rnd }));
const share = xs => xs.filter(Boolean).length / xs.length;
console.log(`      60 ratings from an invented person: called ${Math.round(100 * share(hits.slice(0, 20)))}% of the first 20, ${Math.round(100 * share(hits.slice(-30)))}% of the last 30`);
check('no show asked twice', Object.keys(p.rated).length === 60);
const m = learnTags(ratingsOf(p));
check('it finds what they love and hate', m.weights.warm > 0.3 && m.weights.cynical < -0.3 && m.weights.warm > m.weights.dark);
const st = selfTest(ratingsOf(p)); check('hidden ratings come out in the right order', st.order > 0.72, st.order.toFixed(2));
check('a round reports what moved', changes(learnTags(new Map()), m).length === 3);
check('scores stay between 0 and 100', cands.every(s => { const x = tagScore(s, m).score; return x >= 0 && x <= 100; }));

{ // how each button counts
  const r = ratingsOf({ watched: { a: { __all: 1 }, b: { __all: 1 }, c: { 7: 1 } }, saved: { b: { loved: true }, d: {} }, notForMe: { e: 1 }, rated: { a: { v: 'meh' } } });
  check('a rating beats "seen it"', r.get('a').value === VALUE.meh && r.get('a').w === 1);
  check('loving beats seeing; saving and starting say nothing yet', r.get('b').v === 'loved' && !r.has('c') && !r.has('d'));
  check('passing on a poster counts for half', r.get('e').w === 0.5);
}
{ // the link
  const file = { created: '2026-01-02', services: ['Hulu', 'Apple TV'], hard_filters: { english_audio_required: true },
    stated_nudges_included: { warm: 0.15, nonsense: 9 }, want_list: ['The Crown'],
    rated_shows: [{ title: 'Law & Order: SVU', rating: 'Loved' }, { title: 'Frasier', rating: 'Fine' }, { title: 'No Such Show At All', rating: 'Meh' }] };
  const { taste, missing } = fromFile(file, all);
  check('a taste file finds its shows', byId.get(taste.l[0]).name === 'Law & Order: Special Victims Unit' && byId.get(taste.f[0]).premiered.startsWith('1993'));
  check('and says what it could not find', missing.join() === 'No Such Show At All');
  check('services are the names the app uses', taste.s.join() === 'Hulu,Apple TV Plus');
  check('there and back in a link', JSON.stringify(decode(encode(taste))) === JSON.stringify(taste));
  check('unknown tags are dropped, nonsense is refused', !taste.n.nonsense && decode('%%%') === null && decode(btoa('{"l":["x"]}')) === null);
}
{ // two phones
  const a = { rated: { x: { v: 'loved', addedAt: 5 } }, updatedAt: 1 }, b = { rated: { x: { v: 'meh', addedAt: 9 }, y: { v: 'fine', addedAt: 2 } }, updatedAt: 1 };
  const g = mergeProfile(a, b); check('ratings sync, and the later answer wins', g.rated.x.v === 'meh' && g.rated.y.v === 'fine');
}
console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
