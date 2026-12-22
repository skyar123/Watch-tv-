/**
 * The decision engine, the map under it, and the rules for who competes.
 *
 * The simulation is the part that matters: someone has a mood the app cannot
 * see, answers a few either/ors with human inconsistency, and we check that the
 * show they get suits that mood better than the top of the ranked list did.
 */
import { readFileSync } from 'node:fs';
import { hydrate } from '../src/lib/catalogue.js';
import { parseBrain, similarity, neighbours, moodOf, buildAffinity, brainReady } from '../src/lib/brain.js';
import { buildTaste, buildBaseline } from '../src/lib/taste.js';
import { rankCatalogue, makersOf } from '../src/lib/rank.js';
import { useVotes } from '../src/lib/votes.js';
import { loadRepresentation } from '../src/lib/representation.js';
import { subscribedIds, homeOf } from '../src/lib/services.js';
import * as D from '../src/lib/decide.js';

let bad = 0;
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };
const at = p => new URL(`../${p}`, import.meta.url);
const json = p => JSON.parse(readFileSync(at(p), 'utf8'));

await loadRepresentation(json('src/data/representation.json'));
useVotes(json('public/imdb-votes.json').votes);
const all = [...json('public/catalogue-core.json').shows, ...json('public/catalogue.json').shows].map(hydrate);
buildBaseline(all);
const man = json('public/brain-manifest.json'), bin = readFileSync(at(`public${man.vectors}`));
const byName = n => all.filter(s => s.name === n).sort((a, b) => b.weight - a.weight)[0];

check('without the map, nothing is claimed', !brainReady() && similarity(all[0], all[1]) === null);
parseBrain(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length), json(`public${man.facts}`));
check('the map loads', brainReady());
const sim = (a, b) => similarity(byName(a), byName(b));
check('The Wire is nearer The Shield than Friends', sim('The Wire', 'The Shield') > sim('The Wire', 'Friends') + 0.2);
check('Parks and Recreation neighbours are comedies',
  neighbours(byName('Parks and Recreation'), all, 8).filter(x => x.show.genres.includes('Comedy')).length >= 7);
check('Chernobyl reads darker than Bake Off', moodOf(byName('Chernobyl'), 'dark') > moodOf(byName('The Great British Bake Off'), 'dark') + 0.4);

const now = Date.now(), byKey = new Map(all.map(s => [s.key, s]));
const profile = names => {
  const l = names.map(byName);
  const p = { taste: { explicit: {} }, notForMe: {}, seen: {},
    saved: Object.fromEntries(l.map(s => [s.key, { addedAt: now, loved: true }])),
    watched: Object.fromEntries(l.map(s => [s.key, { __all: now }])) };
  const taste = buildTaste(p, byKey, now);
  return { p, l, taste, affinity: buildAffinity(taste.signals) };
};
const mineIds = subscribedIds(['Netflix', 'Hulu', 'Amazon Prime Video']);
const rankFor = names => {
  const { p, l, taste, affinity } = profile(names);
  return { p, ranked: rankCatalogue(all, { ...p, now, taste, affinity, makers: makersOf(l), mineIds,
    languages: new Set(['English']) }).map(r => ({ ...r.show, _score: r.total, _why: r.reason })) };
};
const A = rankFor(['Breaking Bad', 'The Wire', 'Chernobyl', 'Succession']);
const B = rankFor(['Fleabag', "Schitt's Creek", 'Derry Girls', 'Heartstopper', 'Ted Lasso']);

{ // two passions stay two passions
  const { affinity } = profile(['Breaking Bad', 'The Great British Bake Off']);
  const v = n => affinity(byName(n)).value;
  check('loving two unlike things keeps both', v('The Shield') > v('Law & Order: LA') && v('The Great Pottery Throw Down') > v('Law & Order: LA'));
}

const opts = { mineIds, day: 'test' };
{
  const s = D.shortlist(A.ranked, { ...opts, watched: A.p.watched });
  check('a full shortlist', s.entries.length === 60 && !s.relaxed.length);
  check('nothing already finished', !s.entries.some(e => A.p.watched[e.show.key]));
  check('everything on a service you have', s.entries.every(e => homeOf(e.show, mineIds)?.mine));
  const short = D.shortlist(B.ranked, { ...opts, feels: ['funny'], time: 'short' });
  check('30 minutes means 30 minutes', short.entries.every(e => e.show.averageRuntime <= 35));
  check('funny means comedy', short.entries.slice(0, 10).every(e => e.show.genres.includes('Comedy')),
    short.entries.slice(0, 4).map(e => e.show.name).join(', '));
  const cozy = D.shortlist(A.ranked, { ...opts, feels: ['cozy'] });
  check('a crime fan asking for cozy does not get crime', !cozy.entries.some(e => e.show.genres.includes('Crime')),
    cozy.entries.slice(0, 4).map(e => e.show.name).join(', '));
  const queer = D.shortlist(B.ranked, { ...opts, feels: ['queer'] });
  check('queer finds queer shows', queer.entries.length >= 20, queer.entries.slice(0, 4).map(e => e.show.name).join(', '));
  const none = D.shortlist(A.ranked, { ...opts, mineIds: subscribedIds(['Shudder']), feels: ['romantic'], time: 'short' });
  check('too few on your services is admitted, not hidden', none.relaxed.includes('services') && none.entries.length > 3);
  const again = D.shortlist(A.ranked, { ...opts, skip: new Set([s.entries[0].show.key]) });
  check('a show turned down does not come straight back', !again.entries.some(e => e.show.key === s.entries[0].show.key));
}

/* ── the simulation ── */
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.28318 * rnd());
function evening(ranked) {
  const { entries } = D.shortlist(ranked, opts);
  // Tonight they want something like one random show on the list, and still
  // mostly like what they always like, and have opinions nobody could predict.
  const vibe = entries[Math.floor(rnd() * entries.length)].show;
  const want = entries.map((e, i) => 1.6 * (e.show === vibe ? 1 : similarity(e.show, vibe) ?? 0) - 0.4 * i / 60 + 0.3 * gauss());
  const place = show => { const u = want[entries.findIndex(e => e.show === show)]; return want.filter(x => x > u).length + 1; };
  let st = D.startDecision(entries), taps = 0;
  while (!D.settled(st)) {
    const q = D.nextPair(st);
    const say = want[q.i] + 0.25 * gauss() > want[q.j] + 0.25 * gauss() ? 'a' : 'b';
    st = D.choose(st, q, say); taps++;
  }
  return { got: place(D.verdict(st).winner.show), list: place(entries[0].show), taps, st };
}
const runs = []; for (let i = 0; i < 300; i++) runs.push(evening(i % 2 ? A.ranked : B.ranked));
const med = k => runs.map(r => r[k]).sort((a, b) => a - b)[150];
const share = k => runs.filter(r => r[k] <= 6).length / runs.length;
console.log(`      300 evenings, 60 shows each. Place of the answer in what they really wanted: ` +
  `median ${med('got')} against ${med('list')} for the top of the list; in their top six ` +
  `${Math.round(100 * share('got'))}% against ${Math.round(100 * share('list'))}%; ${med('taps')} taps.`);
// Against a fixed bar, not only against the list: the list keeps getting better,
// which is good, and used to fail this. Picking blind would be 30th and 10%.
check('a few taps beat the ranked list', med('got') < med('list') && share('got') > share('list'));
check('and land near what they wanted', med('got') <= 10 && share('got') >= 0.35);
check('never more than seven taps', runs.every(r => r.taps <= D.MAX_ROUNDS));

{ // vetoes
  const { entries } = D.shortlist(A.ranked, opts);
  let st = D.startDecision(entries);
  const q = D.nextPair(st); st = D.neither(st, q);
  check('neither removes both', st.out.has(q.i) && st.out.has(q.j));
  const w = D.verdict(st).winner.show;
  check('dropping the winner changes the winner', D.verdict(D.drop(st, w.key)).winner.show !== w);
  check('a complaint that rules out everything is ignored', D.dropWhere(st, () => true) === st);
  const v = D.verdict(st);
  check('three different answers', new Set([v.winner, v.runnerUp, v.wildcard].map(e => e.show.key)).size === 3);
  check('two people get two boards', D.boardsFor(entries, ['p1', 'p2']).length === 2);
  let two = D.boardsFor(entries, ['p1', 'p2']);
  const p = D.nextPair(two[0]); two = [D.neither(two[0], p), two[1]];
  check('one veto counts for both', !D.blend(two).out.size === false && ![p.i, p.j].includes(entries.indexOf(D.verdict(D.blend(two)).winner)));
}
check('nobody to choose from is a null, not a crash', D.verdict(D.startDecision([])) === null && D.nextPair(D.startDecision([])) === null);
console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
