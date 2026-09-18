#!/usr/bin/env node
/**
 * Does the Together screen find what two people actually have in common?
 *
 * It did not. Measured on two people with opposite taste, it named the same
 * shared taste on 13 of 15 recommendations — "you both like in English" — and
 * when it had nothing to say it printed one fact about the show twice with a
 * different name in front of each copy:
 *
 *   Skylar: rated 9.5 by 27k people on IMDb · Anja: rated 9.5 by 27k people on IMDb
 *
 * Both of those look like personalisation and are the opposite of it. The
 * checks below are the ones that would have caught them.
 */
import { readFileSync } from 'node:fs';
import { hydrate } from '../src/lib/catalogue.js';
import { buildTaste, buildBaseline, prettyFeature } from '../src/lib/taste.js';
import { rankTogetherCatalogue, commonGround, describeCommonGround } from '../src/lib/rank.js';
import { useVotes } from '../src/lib/votes.js';
import { loadRepresentation } from '../src/lib/representation.js';

await loadRepresentation(JSON.parse(readFileSync('src/data/representation.json', 'utf8')));
useVotes(JSON.parse(readFileSync('public/imdb-votes.json', 'utf8')).votes);
const load = p => JSON.parse(readFileSync(p, 'utf8')).shows.map(hydrate);
const catalogue = [...load('public/catalogue-core.json'), ...load('public/catalogue.json')];
buildBaseline(catalogue);
const byKey = new Map(catalogue.map(s => [s.key, s]));
const find = n => {
  const hit = catalogue.find(s => s.name === n);
  if (!hit) throw new Error(`not in the catalogue: ${n}`);
  return hit;
};

let fails = 0;
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? '✓' : '✗'} ${name}${detail ? '  ' + detail : ''}`);
  if (!ok) fails++;
};

/** What "Love it" writes: the watched sentinel and the loved save, together. */
const loved = names => ({
  watched: Object.fromEntries(names.map(n => [find(n).key, { __all: Date.now() }])),
  saved: Object.fromEntries(names.map(n => [find(n).key, { addedAt: Date.now(), loved: true }])),
  notForMe: {}, taste: { explicit: {} },
});
const person = (name, names) => ({ name, taste: buildTaste(loved(names), byKey), shows: names });
const together = (a, b, n = 15) => rankTogetherCatalogue(catalogue, [a, b], {
  watched: Object.fromEntries([...a.shows, ...b.shows].map(s => [find(s).key, { __all: Date.now() }])),
  notForMe: {}, saved: {}, now: Date.now(),
}).slice(0, n);

/* Two people with almost nothing in common. */
const skylar = person('Skylar', ['Breaking Bad', 'The Wire', 'Chernobyl', 'Succession', 'Severance', 'Fargo']);
const anja = person('Anja', ['Fleabag', "Schitt's Creek", 'Derry Girls',
                             'The Great British Bake Off', 'Ted Lasso', 'Heartstopper']);
/* And two who genuinely overlap. */
const kim = person('Kim', ['Fleabag', 'Succession', 'The Wire', 'Barry', 'Veep', 'Atlanta']);
const sam = person('Sam', ['Succession', 'Barry', 'The Sopranos', 'Veep',
                           'Curb Your Enthusiasm', 'Six Feet Under']);

console.log('1. a shared language is not a shared taste');
const opposites = commonGround([skylar.taste, anja.taste].map(t => ({ taste: t })));
const langs = [...opposites.agreed].filter(f => f.startsWith('lang:'));
check('language never counts as common ground', langs.length === 0,
      langs.join(', ') || 'none, correctly');
const mixed = together(skylar, anja);
const english = mixed.filter(r => /like in English|and in English\./.test(r.reason)).length;
check('and it is not the headline on the whole list', english === 0, `${english}/15 say it`);

console.log('\n2. but a distinctive shared taste still lands');
const overlap = together(kim, sam, 10);
const named = overlap.filter(r => r.agree.length);
check('two people who overlap are told what they overlap on', named.length >= 8,
      `${named.length}/10 name something`);
const ground = describeCommonGround([kim.taste, sam.taste].map(t => ({ taste: t })));
check('and the household summary can say it out loud', ground.agreed.length > 0,
      ground.agreed.join(', ') || 'nothing');
console.log(`   they agree on: ${ground.agreed.join(', ')}`);
console.log(`   top pick: ${overlap[0].show.name} — ${overlap[0].reason}`);

console.log('\n3. one show each is a coincidence, not a household taste');
// Severance and Ted Lasso are both Apple TV and nothing else these two like is.
// Believing that made Apple TV's catalogue 10 of the 15 recommendations.
const apple = [...opposites.agreed].filter(f => f.startsWith('network:'));
check('a network seen once each is not common ground', apple.length === 0,
      apple.join(', ') || 'none, correctly');

console.log('\n4. never the same sentence twice with two names on it');
const doubled = mixed.filter(r => {
  const sides = r.reason.split(' · ');
  return sides.length === 2 && sides[0].replace(/^[^:]+: /, '') === sides[1].replace(/^[^:]+: /, '');
});
check('no reason repeats one fact under both names', doubled.length === 0,
      doubled.map(r => r.show.name).join(', ') || 'none');
const impersonal = mixed.filter(r => /^Nothing either of you/.test(r.reason));
check('when it has nothing personal it says so instead', impersonal.length < mixed.length / 2,
      `${impersonal.length}/15 admit it`);

console.log('\n5. both of you leaning in beats neither of you objecting');
const leaning = mixed.filter(r => r.per.every(x => (x.s.terms.find(t => t.name === 'taste')?.value ?? 0) > 0));
check('most of the list is something you both lean towards', leaning.length >= 8,
      `${leaning.length}/15`);
const blind = mixed.filter(r => r.per.every(x => !x.s.terms.some(t => t.name === 'taste')));
check('and a show neither has any signal for cannot dominate', blind.length <= 4,
      `${blind.length}/15 with no taste term either way`);

console.log('\n6. the arithmetic stays on screen');
const withTerm = mixed.find(r => r.terms.some(t => t.name === 'both of you'));
check('the mutual-taste term is a visible term, not a hidden thumb',
      Boolean(withTerm), withTerm ? `${withTerm.show.name}: ${withTerm.terms.find(t => t.name === 'both of you').why}` : 'missing');

console.log('\n── what the two opposites are actually offered ──');
for (const r of mixed.slice(0, 6)) {
  console.log(`   ${r.show.name.slice(0, 30).padEnd(32)} ${r.total.toFixed(2).padStart(6)}  ${r.reason.slice(0, 96)}`);
}

console.log(`\n${fails ? `${fails} failure(s)` : 'Together finds real overlap, or admits there is none'}`);
process.exit(fails ? 1 : 0);
