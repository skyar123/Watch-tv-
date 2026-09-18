#!/usr/bin/env node
/**
 * "I have seen this and I liked it" must retire a show WITHOUT it reading as a
 * dislike. Those are different facts and the app was getting one of them wrong.
 *
 * declareFinished records a `__all` sentinel, because demanding sixty-two taps
 * to say one thing would make the fastest way to teach the app the slowest
 * thing to do. rank.js did not know about the sentinel: it asked
 * `done / total >= 0.9`, a feed card has no episode list so `total` was 0, and
 * it fell through to `done > 4`. One sentinel is not more than four, so a show
 * you had just marked watched came back as IN PROGRESS, scored HIGHER than
 * before, and was captioned "you are 1 episodes in".
 */
import { scoreCandidate } from '../src/lib/rank.js';
import { buildTaste, SIGNAL } from '../src/lib/taste.js';
import { isFinished } from '../src/lib/derive.js';

let fails = 0;
const check = (n, ok, d = '') => { console.log(`  ${ok ? '✓' : '✗'} ${n}${d ? '  ' + d : ''}`); if (!ok) fails++; };

const show = { key: 'tvmaze:1', tvmazeId: 1, name: 'A Show', episodes: null,
               genres: ['Drama'], weight: 80, rating: 8, premiered: '2020',
               status: { key: 'ended' }, network: 'HBO', language: 'English' };
const base = { saved: {}, notForMe: {}, seen: {}, taste: { sampleSize: 0, features: {} } };

console.log('telling it you have seen something');
const cold = scoreCandidate(show, { ...base, watched: {} });
const seen = scoreCandidate(show, { ...base, watched: { 'tvmaze:1': { __all: Date.now() } } });
check('it leaves the feed', seen.total === -Infinity, seen.excluded || `scored ${seen.total}`);
check('and does not come back as "in progress"',
      !seen.terms.some(t => t.name === 'in progress'));
check('the old behaviour raised the score instead',
      cold.total > 0 && seen.total < cold.total, `${cold.total.toFixed(2)} -> excluded`);

console.log('but a show you are actually part-way through stays');
const eps = Array.from({ length: 20 }, (_, i) => ({ id: i, type: 'regular' }));
const mid = scoreCandidate({ ...show, episodes: eps },
  { ...base, watched: { 'tvmaze:1': { 1: 1, 2: 1, 3: 1 } } });
check('three of twenty is not finished', mid.total !== -Infinity);
check('and it says how far in you are',
      /3 episodes in/.test(mid.terms.find(t => t.name === 'in progress')?.why || ''),
      mid.terms.find(t => t.name === 'in progress')?.why);
const nearly = scoreCandidate({ ...show, episodes: eps },
  // Keyed by SHOW, then by episode. Getting that wrong in the test made a
  // finished show look unfinished, which is the same shape as the bug.
  { ...base, watched: { 'tvmaze:1': Object.fromEntries(eps.slice(0, 19).map(e => [e.id, 1])) } });
check('nineteen of twenty is finished', nearly.total === -Infinity);

console.log('and it is a compliment, not a complaint');
check('a finish outweighs a save in the taste model',
      SIGNAL.finished > SIGNAL.saved, `finished ${SIGNAL.finished} vs saved ${SIGNAL.saved}`);
check('and it is a positive signal, unlike a hide',
      SIGNAL.finished > 0 && SIGNAL.hidden > 0 && SIGNAL.loved > SIGNAL.finished,
      `loved ${SIGNAL.loved} > finished ${SIGNAL.finished}; hidden ${SIGNAL.hidden} counts against`);

// The real proof: a finish pulls the model TOWARD shows like it.
const showsByKey = new Map([['tvmaze:1', { ...show, key: 'tvmaze:1' }]]);
const taste = buildTaste({ watched: { 'tvmaze:1': { __all: Date.now() } },
                           saved: {}, notForMe: {}, taste: { explicit: {} } }, showsByKey);
const hbo = taste.weights?.['network:HBO'];
check('marking it watched teaches the model to like its network',
      (hbo ?? 0) > 0, `network:HBO scores ${(hbo ?? 0).toFixed(2)}`);

console.log('\nthe shared definition of finished');
check('the sentinel alone counts', isFinished({ episodes: null }, { __all: 1 }));
check('an empty record does not', !isFinished({ episodes: null }, {}));
check('and nothing recorded does not', !isFinished({ episodes: null }, undefined));

console.log(`\n${fails ? `${fails} failure(s)` : 'seen and liked retires a show without counting against it'}`);
process.exit(fails ? 1 : 0);
