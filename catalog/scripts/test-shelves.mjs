/** Does the Saved page put a show where a person would look for it? */
import { readFileSync } from 'node:fs';
import { hydrate } from '../src/lib/catalogue.js';
import { useTags } from '../src/lib/tags.js';
import { shelfOf, shelve } from '../src/lib/shelves.js';
const json = p => JSON.parse(readFileSync(new URL(`../public/${p}`, import.meta.url)));
const all = [...json('catalogue-core.json').shows, ...json('catalogue.json').shows].map(hydrate);
const find = n => all.filter(s => s.name.toLowerCase() === n.toLowerCase()).sort((a, b) => b.weight - a.weight)[0];
let bad = 0;
const check = (n, ok, x = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}  (${x})`); };
useTags(json(json('brain-manifest.json').tags.slice(1)));
const want = { 'The Pitt': 'hospital', "Grey's Anatomy": 'hospital', Severance: 'worlds', 'Stranger Things': 'worlds',
  Mindhunter: 'crime', Ozark: 'crime', 'Ted Lasso': 'warm', "Schitt's Creek": 'warm', 'Abbott Elementary': 'warm',
  Barry: 'edge|crime', "It's Always Sunny in Philadelphia": 'edge|funny', Seinfeld: 'funny|edge', Heartstopper: 'love|warm|heart',
  'One Day': 'love', 'This Is Us': 'heart', Succession: 'heavy|edge', "The Handmaid's Tale": 'heavy|worlds',
  'Planet Earth': 'real', 'BoJack Horseman': 'animated', 'Emily in Paris': 'love|funny|warm', Fleabag: 'edge|warm|love',
  'Reservation Dogs': 'warm|edge', 'The Bear': 'edge|warm|heart|heavy', 'Better Things': 'warm' };
for (const [n, w] of Object.entries(want)) { const g = shelfOf(find(n)); check(n, w.split('|').includes(g.id), g.name); }
const some = all.slice(0, 4000), out = shelve(some);
check('every show is on exactly one shelf', out.reduce((n, s) => n + s.shows.length, 0) === 4000);
console.log('   ' + out.map(s => `${s.name} ${s.shows.length}`).join(', '));
process.exit(bad ? 1 : 0);
