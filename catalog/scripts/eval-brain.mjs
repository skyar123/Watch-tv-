#!/usr/bin/env node
/**
 * Does it find a show you love that it has not been told about?
 *
 * Real viewers, none of whom the map was built from. Each one's loved shows go
 * in except one, exactly as the app would store them, and the app's own ranker
 * orders the catalogue. Then: where did the hidden one land?
 *
 *   scripts/brain/README.md explains how to build the held-out map
 *   node scripts/eval-brain.mjs <heldout-dir> [--src <other checkout>/src]
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const dir = process.argv[2];
if (!dir || !existsSync(join(dir, 'viewers.json'))) {
  console.log('usage: eval-brain.mjs <heldout-dir>   (see scripts/brain/README.md)');
  process.exit(dir ? 1 : 0);
}
const opt = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
const src = resolve(opt('--src', 'src'));
const people = +opt('--viewers', 120);
const json = f => JSON.parse(readFileSync(f, 'utf8'));
const { hydrate } = await import(join(src, 'lib/catalogue.js'));
const { buildTaste, buildBaseline } = await import(join(src, 'lib/taste.js'));
const rank = await import(join(src, 'lib/rank.js'));
const { useVotes } = await import(join(src, 'lib/votes.js'));
const { loadRepresentation } = await import(join(src, 'lib/representation.js'));
await loadRepresentation(json('src/data/representation.json'));
useVotes(json('public/imdb-votes.json').votes);
const all = [...json('public/catalogue-core.json').shows, ...json('public/catalogue.json').shows].map(hydrate);
buildBaseline(all);
const byKey = new Map(all.map(s => [s.key, s]));

let brain = null;
if (existsSync(join(src, 'lib/brain.js'))) {
  brain = await import(join(src, 'lib/brain.js'));
  const m = json(join(dir, 'brain-manifest.json'));
  const b = readFileSync(join(dir, m.vectors));
  brain.parseBrain(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), json(join(dir, m.facts)));
}
let tags = null;
if (brain && existsSync(join(src, 'lib/tags.js'))) {
  tags = await import(join(src, 'lib/tags.js'));
  tags.useTags(json(`public${json('public/brain-manifest.json').tags}`));
}
const tw = opt('--tags', null);
const pw = process.argv.includes('--picks') && process.argv[process.argv.indexOf('--picks') + 1];
if (pw) rank.tunePicks([0, ...pw.split(',').map(Number)]);
if (tw) rank.tuneTags(...tw.split(',').map(Number));
const onMap = brain ? all.filter(s => brain.hasVector(s)) : null;
// Same candidates for both, so neither wins by having fewer shows to order.
const ids = new Set(json(join(dir, 'pool-ids.json')));
const pool = onMap || all.filter(s => ids.has(s.tvmazeId));

const now = Date.now();
const viewers = json(join(dir, 'viewers.json')).filter(v => v.liked.length >= 5).slice(+opt('--from', 0));
const near = opt('--near', null);
for (const w of near ? near.split(',').map(Number) : [null]) {
  if (w !== null) rank.tuneNear(w);
  let seed = 5; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const at = []; let shown = new Map();
  for (const v of viewers) {
    if (at.length >= people) break;
    const loved = v.liked.map(i => byKey.get(`tvmaze:${i}`)).filter(Boolean);
    if (loved.length < 5) continue;
    const hidden = loved[Math.floor(rnd() * loved.length)];
    const rest = loved.filter(s => s !== hidden);
    const p = { taste: { explicit: {} }, seen: {},
      saved: Object.fromEntries(rest.map(s => [s.key, { addedAt: now, loved: true }])),
      watched: Object.fromEntries(rest.map(s => [s.key, { __all: now }])),
      notForMe: Object.fromEntries(v.no.map(i => [`tvmaze:${i}`, now]).filter(([k]) => k !== hidden.key)) };
    const taste = buildTaste(p, byKey, now);
    const ctx = { ...p, taste, now, appetite: rank.appetiteOf(p, byKey),
      languages: new Set(rest.map(s => s.language)) };
    if (brain) { ctx.affinity = brain.buildAffinity(taste.signals); ctx.makers = rank.makersOf(rest); }
    if (tags && tw !== '0') ctx.tagModel = tags.learnTags(tags.ratingsOf(p));
    const out = rank.rankCatalogue(pool, ctx);
    at.push(out.findIndex(r => r.show.key === hidden.key));
    for (const r of out.slice(0, 20)) shown.set(r.show.key, (shown.get(r.show.key) || 0) + 1);
  }
  const hit = k => (100 * at.filter(i => i >= 0 && i < k).length / at.length).toFixed(1) + '%';
  const med = at.slice().sort((a, b) => a - b)[at.length >> 1];
  console.log(`${w === null ? '' : `near ${w}  `}viewers ${at.length}  shows ${pool.length}  ` +
    `top 10 ${hit(10)}  top 20 ${hit(20)}  top 50 ${hit(50)}  top 100 ${hit(100)}  median place ${med + 1}  ` +
    `different shows across everyone's top 20: ${shown.size}`);
}
