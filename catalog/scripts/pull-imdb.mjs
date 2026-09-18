#!/usr/bin/env node
/**
 * IMDb's official datasets, as a second source of truth.
 *
 * "Why do we think TVmaze knows all the shows?" is the right question. It does
 * not. TVmaze holds 89,985 titles and it is one community database. IMDb
 * publishes the whole of its own index as free bulk TSV at datasets.imdbws.com
 * with no key and no rate limit, which makes it the only other complete census
 * of television available to this app.
 *
 * Two things come out of it, and the second matters more than the first.
 *
 *   1. COVERAGE. How many television series exist that TVmaze has never heard
 *      of, and are any of them things anyone would want? Measured rather than
 *      assumed.
 *
 *   2. VOTE COUNTS. This is the big one. Every rating in this app is a TVmaze
 *      average with no sample size attached, which is why rank.js has to shrink
 *      ratings toward the mean using popularity as a stand-in for how many
 *      people voted. IMDb gives numVotes directly. A 9.1 from 41 people and a
 *      9.1 from 1.4 million stop looking identical.
 *
 * The join is by IMDb id, which TVmaze already hands over in externals.imdb and
 * the bake already keeps as `d`, so this is an honest key rather than a title
 * match. Titles are never matched on text here: that is how you end up
 * attaching Breaking Bad's rating to a different show with the same name.
 *
 *   node scripts/pull-imdb.mjs            # fetch, filter, write the join file
 *   node scripts/pull-imdb.mjs --census   # report coverage only, write nothing
 *
 * The basics file is 227 MB gzipped and about 1 GB open, so it is never written
 * to disk: it is filtered line by line out of the network stream and only the
 * television rows survive.
 */
import { createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { createInterface } from 'node:readline';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const CENSUS_ONLY = process.argv.includes('--census');
const OUT = 'public/imdb-votes.json';
/**
 * The filtered television rows, kept outside the repo. Re-downloading 227 MB to
 * change a console.log is not a reasonable way to work, and this file is a
 * derived artefact of a source that publishes daily, so it does not belong in
 * git either.
 */
const CACHE = process.env.IMDB_CACHE ||
  '/tmp/claude-0/-home-user-Watch-tv-/5e397133-7fca-54a2-aec4-39e8890ec944/scratchpad/imdb-tv.json';

const TV_TYPES = new Set(['tvSeries', 'tvMiniSeries']);

async function streamTsv(url, onRow) {
  const res = await fetch(url, { signal: AbortSignal.timeout(600000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const lines = createInterface({
    input: Readable.fromWeb(res.body).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  let header = null, n = 0;
  for await (const line of lines) {
    if (!header) { header = line.split('\t'); continue; }
    onRow(line.split('\t'), header);
    if (++n % 1000000 === 0) process.stdout.write(`\r  ${(n / 1e6).toFixed(0)}M rows…   `);
  }
  process.stdout.write('\r');
  return n;
}

let tv = new Map();                         // tconst -> { title, start, end, genres }
let total = 0;

if (existsSync(CACHE) && !process.argv.includes('--refresh')) {
  const c = JSON.parse(readFileSync(CACHE, 'utf8'));
  tv = new Map(Object.entries(c.tv));
  total = c.total;
  console.log(`using the cached IMDb television rows (${tv.size.toLocaleString()} series). ` +
              `--refresh to pull them again.`);
} else {
await (async () => {
console.log('title.basics.tsv.gz (227 MB, filtered in the stream)…');
total = await streamTsv('https://datasets.imdbws.com/title.basics.tsv.gz', (c) => {
  // tconst titleType primaryTitle originalTitle isAdult startYear endYear runtime genres
  if (!TV_TYPES.has(c[1])) return;
  if (c[4] === '1') return;                 // adult titles are not what this app is
  tv.set(c[0], {
    t: c[2],
    s: c[5] === '\\N' ? null : +c[5],
    e: c[6] === '\\N' ? null : +c[6],
    g: c[8] === '\\N' ? null : c[8],
    k: c[1] === 'tvMiniSeries' ? 'mini' : 'series',
  });
});
console.log(`  ${total.toLocaleString()} titles in IMDb, of which ${tv.size.toLocaleString()} are television series`);

console.log('title.ratings.tsv.gz…');
let rated = 0;
await streamTsv('https://datasets.imdbws.com/title.ratings.tsv.gz', (c) => {
  const row = tv.get(c[0]);
  if (!row) return;
  row.r = +c[1];
  row.v = +c[2];
  rated++;
});
console.log(`  ${rated.toLocaleString()} of them carry a rating and a vote count`);
writeFileSync(CACHE, JSON.stringify({ total, tv: Object.fromEntries(tv) }));
})();
}
const ratedCount = [...tv.values()].filter(r => r.v != null).length;
console.log(`IMDb: ${total.toLocaleString()} titles, ${tv.size.toLocaleString()} television series, ` +
            `${ratedCount.toLocaleString()} of them rated`);

/* ── what does TVmaze already have? ─────────────────────────────────────── */
const load = p => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).shows : []);
const mine = [...load('public/catalogue-core.json'), ...load('public/catalogue.json')];
const mineImdb = new Set(mine.map(s => s.d).filter(Boolean));
console.log(`\nthe baked catalogue: ${mine.length.toLocaleString()} shows, ` +
            `${mineImdb.size.toLocaleString()} of them carrying an IMDb id ` +
            `(${(100 * mineImdb.size / mine.length).toFixed(0)}%)`);

let matched = 0;
for (const id of mineImdb) if (tv.has(id)) matched++;
console.log(`  ${matched.toLocaleString()} match a television series in IMDb`);

const missing = [...tv].filter(([id]) => !mineImdb.has(id));
console.log(`  ${missing.length.toLocaleString()} IMDb series are NOT in the baked catalogue`);

// Are the missing ones anything anyone would watch? Sort by votes.
const notable = missing.filter(([, r]) => (r.v ?? 0) >= 5000)
  .sort((a, b) => (b[1].v ?? 0) - (a[1].v ?? 0));
console.log(`  of those, ${notable.length.toLocaleString()} have 5,000+ IMDb votes:`);
for (const [id, r] of notable.slice(0, 20)) {
  console.log(`    ${String(r.t).slice(0, 44).padEnd(44)} ${r.s ?? '?'}  ${r.r}  ${r.v.toLocaleString()} votes  ${id}`);
}

const byVotes = n => missing.filter(([, r]) => (r.v ?? 0) >= n).length;
console.log(`\n  missing by how many people voted: ` +
            `1k+ ${byVotes(1000).toLocaleString()} · 10k+ ${byVotes(10000).toLocaleString()} · ` +
            `100k+ ${byVotes(100000).toLocaleString()}`);

if (CENSUS_ONLY) { console.log('\n--census: nothing written'); process.exit(0); }

/* ── write the join: votes for shows we already have ────────────────────── */
const votes = {};
let joined = 0;
for (const id of mineImdb) {
  const r = tv.get(id);
  if (!r || r.v == null) continue;
  votes[id] = [r.r, r.v];                   // [rating, numVotes]
  joined++;
}
const doc = {
  version: 1,
  source: 'datasets.imdbws.com title.basics + title.ratings',
  bakedAt: new Date().toISOString(),
  note: 'IMDb id -> [rating, numVotes]. Joined on the id TVmaze reports in ' +
        'externals.imdb, never on the title.',
  imdbSeriesTotal: tv.size,
  matched: joined,
  votes,
};
const json = JSON.stringify(doc);
if (existsSync(OUT)) writeFileSync(OUT + '.prev', readFileSync(OUT));
writeFileSync(OUT, json);
console.log(`\n  wrote ${OUT}: ${joined.toLocaleString()} shows with a real vote count, ` +
            `${(json.length / 1e6).toFixed(2)} MB raw, ` +
            `${(gzipSync(Buffer.from(json), { level: 9 }).length / 1e3).toFixed(0)} kB gzipped`);
