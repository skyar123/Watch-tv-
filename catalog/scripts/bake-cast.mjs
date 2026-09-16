#!/usr/bin/env node
/**
 * Who leads each show, so "female-led" can be a fact rather than a guess.
 *
 * TVmaze returns cast in billing order and records a gender on each person, so
 * the first-billed name is checkable data and not an inference from the title
 * or the poster. That matters: the alternative approaches to this question are
 * all guesses dressed up as answers, and a section that quietly gets it wrong
 * about who is in a show is worse than no section.
 *
 * Three things it is careful about:
 *
 *   • Presenters and voice roles are flagged, not silently counted. "Led by"
 *     means something different for a documentary narrator and a drama lead,
 *     and `self` and `voice` come straight from TVmaze.
 *   • A gender TVmaze does not record is stored as null and reported as
 *     unknown. It is never inferred from a name.
 *   • An ensemble is recognised rather than flattened. When the top three
 *     billed are two women and a man, calling it female-led on the strength of
 *     billing position alone would be a stretch, so the share is stored and
 *     the app can say "three of the top four" instead.
 *
 *   node scripts/bake-cast.mjs                 # top 20,000 by popularity
 *   node scripts/bake-cast.mjs --limit 2000    # a quicker pass
 *
 * One request per show, so it is deliberately bounded. Shows outside the pass
 * report as not checked, the same as every other unknown in this app.
 */
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(n); return i === -1 ? d : args[i + 1]; };
const LIMIT = Number(flag('--limit', 20000));
const CONCURRENCY = Number(flag('--conc', 6));
const OUT = 'public/cast.json';
const UA = 'tonight/bake-cast';

const load = p => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).shows : []);
const all = [...load('public/catalogue-core.json'), ...load('public/catalogue.json')];
// Popularity order, because this is bounded and the bound should fall on the
// shows nobody was going to scroll to.
const targets = all
  .slice()
  .sort((a, b) => (b.w ?? 0) - (a.w ?? 0) || (b.r ?? 0) - (a.r ?? 0))
  .slice(0, LIMIT);

console.log(`looking up the cast of ${targets.length.toLocaleString()} shows ` +
            `of ${all.length.toLocaleString()}…`);

async function castOf(id, attempt = 0) {
  try {
    const res = await fetch(`https://api.tvmaze.com/shows/${id}?embed[]=cast`,
      { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    if (res.status === 404) return [];
    if (res.status === 429) throw new Error('rate limited');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json())._embedded?.cast || [];
  } catch (e) {
    if (attempt >= 4) throw e;
    await new Promise(r => setTimeout(r, 600 * 2 ** attempt));
    return castOf(id, attempt + 1);
  }
}

const out = {};
let done = 0, failed = 0;
const t0 = Date.now();

const queue = targets.slice();
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (queue.length) {
    const show = queue.pop();
    try {
      const cast = await castOf(show.i);
      if (cast.length) {
        const top = cast.slice(0, 4).map(c => ({
          n: c.person?.name,
          g: c.person?.gender || null,          // null means TVmaze does not say
          s: c.self ? 1 : undefined,
          v: c.voice ? 1 : undefined,
        })).filter(p => p.n);
        if (top.length) {
          const known = top.filter(p => p.g);
          out[show.i] = {
            // The billed lead, and the share of the top four who are women, so
            // an ensemble can be described as one instead of being reduced to
            // whoever happens to be billed first.
            l: top[0].n,
            g: top[0].g,
            f: known.length ? known.filter(p => p.g === 'Female').length : 0,
            k: known.length,
            s: top[0].s,
            v: top[0].v,
          };
        }
      }
    } catch { failed++; }
    if (++done % 500 === 0) {
      const rate = done / ((Date.now() - t0) / 1000);
      const left = Math.round((targets.length - done) / rate);
      process.stdout.write(`\r  ${done.toLocaleString()}/${targets.length.toLocaleString()} ` +
        `· ${Object.keys(out).length.toLocaleString()} with a cast · ${failed} failed ` +
        `· ~${Math.floor(left / 60)}m left    `);
    }
  }
}));

const withCast = Object.keys(out).length;
console.log(`\r  done: ${withCast.toLocaleString()} of ${targets.length.toLocaleString()} ` +
            `have a cast recorded, ${failed} failed, ` +
            `${((Date.now() - t0) / 1000 / 60).toFixed(1)}m          `);

const rows = Object.values(out);
const female = rows.filter(r => r.g === 'Female').length;
const male = rows.filter(r => r.g === 'Male').length;
const unknown = rows.filter(r => !r.g).length;
console.log(`  billed lead: ${female.toLocaleString()} women · ${male.toLocaleString()} men · ` +
            `${unknown.toLocaleString()} TVmaze does not say`);
const majority = rows.filter(r => r.k >= 2 && r.f * 2 > r.k).length;
console.log(`  women are most of the top-billed four in ${majority.toLocaleString()} shows`);
console.log(`  of the female-led, ${rows.filter(r => r.g === 'Female' && r.s).length} are ` +
            `presenting as themselves and ${rows.filter(r => r.g === 'Female' && r.v).length} are voice roles`);

const doc = {
  version: 1,
  source: 'api.tvmaze.com/shows/{id}?embed[]=cast',
  bakedAt: new Date().toISOString(),
  checked: targets.length,
  withCast,
  note: 'tvmaze id -> { l: billed lead, g: their gender or null, f: women among ' +
        'the top four with a recorded gender, k: how many of those four have one, ' +
        's: lead appears as themselves, v: lead is a voice role }. Gender is ' +
        "TVmaze's own field and is never inferred from a name.",
  cast: out,
};
const json = JSON.stringify(doc);
if (existsSync(OUT)) writeFileSync(OUT + '.prev', readFileSync(OUT));
writeFileSync(OUT, json);
console.log(`  wrote ${OUT}: ${(json.length / 1e6).toFixed(2)} MB raw, ` +
            `${(gzipSync(Buffer.from(json), { level: 9 }).length / 1e3).toFixed(0)} kB gzipped`);
