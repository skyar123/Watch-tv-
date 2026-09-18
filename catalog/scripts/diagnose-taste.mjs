#!/usr/bin/env node
/**
 * What does the taste model actually believe, for a person who has only ever
 * said yes?
 *
 * This is a measurement, not a test. It exists because "the recommendations
 * are not personal" is an impression, and an impression cannot be fixed. The
 * numbers below either show a broken model or they do not.
 */
import { readFileSync } from 'node:fs';
import { hydrate } from '../src/lib/catalogue.js';
import { buildTaste, buildBaseline, featuresOf, prettyFeature } from '../src/lib/taste.js';
import { rankCatalogue, rankTogetherCatalogue } from '../src/lib/rank.js';
import { useVotes } from '../src/lib/votes.js';
import { loadRepresentation } from '../src/lib/representation.js';

await loadRepresentation(JSON.parse(readFileSync('src/data/representation.json', 'utf8')));
const load = p => JSON.parse(readFileSync(p, 'utf8')).shows.map(hydrate);
const catalogue = [...load('public/catalogue-core.json'), ...load('public/catalogue.json')];
buildBaseline(catalogue);
useVotes(JSON.parse(readFileSync('public/imdb-votes.json', 'utf8')).votes);
const byKey = new Map(catalogue.map(s => [s.key, s]));
const find = n => {
  const hit = catalogue.find(s => s.name === n);
  if (!hit) throw new Error(`not in the catalogue: ${n}`);
  return hit;
};

/* Two people who should not get the same answer. */
const SKYLAR = ['Breaking Bad', 'The Wire', 'Chernobyl', 'Succession', 'Severance', 'Fargo'];
const ANJA   = ['Fleabag', 'Schitt\'s Creek', 'Derry Girls', 'The Great British Bake Off', 'Ted Lasso', 'Heartstopper'];

// Exactly what declareFinished(show, { loved: true }) writes: the __all
// sentinel AND the loved save. Setting only the save is not a state the app can
// ever be in, and it made the ranker recommend people their own favourites.
const profileOf = names => ({
  taste: { explicit: {} }, notForMe: {},
  watched: Object.fromEntries(names.map(n => [find(n).key, { __all: Date.now() }])),
  saved: Object.fromEntries(names.map(n => [find(n).key, { addedAt: Date.now(), loved: true }])),
});

const report = (who, names) => {
  const taste = buildTaste(profileOf(names), byKey);
  const ws = Object.entries(taste.weights);
  const pos = ws.filter(([, w]) => w > 0.05);
  const neg = ws.filter(([, w]) => w < -0.05);
  const zero = ws.length - pos.length - neg.length;
  console.log(`\n=== ${who} — ${names.length} loved, 0 hidden ===`);
  console.log(`  pos mass ${taste.pos.toFixed(1)}  neg mass ${taste.neg.toFixed(1)}  split ${taste.split.toFixed(3)}`);
  console.log(`  features: ${ws.length}   positive ${pos.length}   NEGATIVE ${neg.length}   ~zero ${zero}`);
  const shown = ws.sort((a, b) => b[1] - a[1]);
  console.log('  strongest:');
  for (const [f, w] of shown.slice(0, 4)) console.log(`    ${w >= 0 ? '+' : ''}${w.toFixed(2)}  ${prettyFeature(f)}`);
  console.log('  weakest:');
  for (const [f, w] of shown.slice(-4)) console.log(`    ${w >= 0 ? '+' : ''}${w.toFixed(2)}  ${prettyFeature(f)}`);

  // The features of a show they explicitly LOVED. These should be positive.
  const seedFeats = featuresOf(find(names[0]));
  const seedW = seedFeats.map(f => [f, taste.weights[f] ?? 0]);
  const wrong = seedW.filter(([, w]) => w < -0.05);
  console.log(`  on "${names[0]}", which they loved: ${seedW.length} features, ${wrong.length} scored NEGATIVE`);
  for (const [f, w] of seedW) console.log(`    ${w >= 0 ? '+' : ''}${w.toFixed(2)}  ${prettyFeature(f)}`);
  return taste;
};

const tSky = report('Skylar', SKYLAR);
const tAnja = report('Anja', ANJA);

const ctx = (t, names) => ({ taste: t, notForMe: {}, saved: {}, now: Date.now(),
  watched: Object.fromEntries(names.map(n => [find(n).key, { __all: Date.now() }])) });
const top = (t, names, n = 15) => rankCatalogue(catalogue, ctx(t, names)).slice(0, n);

const listing = (who, rows) => {
  const withTaste = rows.filter(r => r.terms.some(x => x.name === 'taste'));
  console.log(`\n=== ${who}: top 15 ===`);
  console.log(`  carry a taste term: ${withTaste.length}/15`);
  for (const r of rows) {
    const t = r.terms.find(x => x.name === 'taste');
    console.log(`   ${r.show.name.slice(0, 34).padEnd(34)} ${r.total.toFixed(2).padStart(6)}  ${t ? `taste ${t.value.toFixed(2)}` : 'no taste term'}`);
  }
  return rows;
};

const sky = listing('Skylar', top(tSky, SKYLAR));
const anja = listing('Anja', top(tAnja, ANJA));
const overlap = sky.filter(a => anja.some(b => b.show.key === a.show.key));
console.log(`\n=== two opposite people share ${overlap.length}/15 of their top picks ===`);
for (const o of overlap) console.log(`   ${o.show.name}`);

const people = [
  { name: 'Skylar', taste: tSky },
  { name: 'Anja', taste: tAnja },
];
const bothWatched = Object.fromEntries([...SKYLAR, ...ANJA].map(n => [find(n).key, { __all: Date.now() }]));
const tog = rankTogetherCatalogue(catalogue, people, { watched: bothWatched, notForMe: {}, saved: {}, now: Date.now() }).slice(0, 15);
console.log('\n=== Together: top 15 ===');
const fromSky = tog.filter(r => sky.some(s => s.show.key === r.show.key)).length;
const fromAnja = tog.filter(r => anja.some(s => s.show.key === r.show.key)).length;
console.log(`  also in Skylar's 15: ${fromSky}   also in Anja's 15: ${fromAnja}`);
for (const r of tog) console.log(`   ${r.show.name.slice(0, 34).padEnd(34)} ${r.total.toFixed(2).padStart(7)}  ${r.reason}`);

/* ── and a couple who DO overlap, so the agreement path is not just dead ── */
const KIM  = ['Fleabag', 'Succession', 'The Wire', 'Barry', 'Veep', 'Atlanta'];
const SAM  = ['Succession', 'Barry', 'The Sopranos', 'Veep', 'Curb Your Enthusiasm', 'Six Feet Under'];
const tKim = buildTaste(profileOf(KIM), byKey);
const tSam = buildTaste(profileOf(SAM), byKey);
const pair = [{ name: 'Kim', taste: tKim }, { name: 'Sam', taste: tSam }];
const bothSeen = Object.fromEntries([...KIM, ...SAM].map(n => [find(n).key, { __all: Date.now() }]));
const shared = rankTogetherCatalogue(catalogue, pair, { watched: bothSeen, notForMe: {}, saved: {}, now: Date.now() }).slice(0, 10);
const named = shared.filter(r => r.agree.length);
console.log(`\n=== two people who overlap: ${named.length}/10 name a shared taste ===`);
for (const r of shared) console.log(`   ${r.show.name.slice(0, 34).padEnd(34)} ${r.total.toFixed(2).padStart(7)}  ${r.reason}`);
