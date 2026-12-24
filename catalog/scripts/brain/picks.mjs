/** picks.txt to src/data/picks.json, by tvmaze id. Run after editing it: node scripts/brain/picks.mjs */
import { readFileSync, writeFileSync } from 'node:fs';
import { hydrate } from '../../src/lib/catalogue.js';
import { useVotes, ratingOf } from '../../src/lib/votes.js';
const at = p => new URL(`../../${p}`, import.meta.url), json = p => JSON.parse(readFileSync(at(p), 'utf8'));
useVotes(json('public/imdb-votes.json').votes);
const bare = s => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const by = new Map();
for (const s of [...json('public/catalogue-core.json').shows, ...json('public/catalogue.json').shows].map(hydrate)) {
  const k = bare(s.name); by.set(k, [...(by.get(k) || []), s]);
}
const out = {}, miss = [];
for (const line of readFileSync(at('scripts/brain/picks.txt'), 'utf8').split('\n')) {
  if (!line || line[0] === '#') continue;
  const [n, title, on, pitch] = line.split('|');
  const [, name, y] = title.match(/^(.*?)(?: \((\d{4})\))?$/);
  const s = (by.get(bare(name)) || []).filter(s => !y || s.premiered?.startsWith(y))
    .sort((a, b) => (ratingOf(b)?.votes ?? 0) - (ratingOf(a)?.votes ?? 0))[0];
  if (!s) { miss.push(title); continue; }
  if (process.argv.includes('-v')) console.log(n, s.name, s.premiered?.slice(0, 4), s.network, ratingOf(s)?.votes);
  out[s.tvmazeId] = on ? [Number(n), pitch, on] : [Number(n), pitch];
}
writeFileSync(at('src/data/picks.json'), JSON.stringify(out).replace(/\],/g, '],\n') + '\n');
console.log(Object.keys(out).length, 'picks;', 'not in the catalogue:', miss.join(', ') || 'none');
