/** YouTube title parsing, review picking, and the household merge. No network. */
import { isTrailer, showNameIn, tidy } from '../netlify/functions/drops.js';
import { rankReviews } from '../netlify/functions/videos.js';
import { foldIn, cleanProfile } from '../netlify/functions/household.js';

let bad = 0;
const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };
for (const [title, want] of [
  ['The Pitt Season 3 | Official Trailer | HBO Max', 'The Pitt'],
  ['Slow Horses — Season 6 Official Trailer | Apple TV', 'Slow Horses'],
  ['Wednesday: Season 3 | Official Teaser | Netflix', 'Wednesday'],
  ['The Bear Final Season Trailer', 'The Bear'],
]) check(`"${title}" is ${want}`, showNameIn(title) === want, showNameIn(title));
check('a clip is not a trailer', !isTrailer('Best moments from The Office'));
check('a trailer reaction is not a trailer', !isTrailer('The Pitt Trailer REACTION'));
const now = Date.now();
check('the same trailer from two channels is one', tidy([
  { title: 'The Pitt Season 3 | Official Trailer', at: now - 1 }, { title: 'The Pitt Trailer (2026)', at: now - 9 },
], now).length === 1);

const picks = rankReviews([
  { id: 'a', title: 'Severance Review (Spoiler Free)', views: 5000, duration: '8:00' },
  { id: 'b', title: 'Severance ENDING EXPLAINED', views: 9e6, duration: '12:00' },
  { id: 'c', title: 'Severance Season 2 Review', views: 1e6, duration: '9:00' },
  { id: 'd', title: 'Severance Review', views: 900000, duration: '11:00' },
  { id: 'e', title: 'My severance pay: worth it?', views: 1e6, duration: '6:00' },
], 'Severance');
check('spoiler free first, endings and later seasons never', picks.map(p => p.id).join('') === 'ad', picks.map(p => p.id).join(''));

const P = (o = {}) => ({ name: 'x', saved: {}, watched: {}, notForMe: {}, gone: {}, updatedAt: 1, ...o });
const T = now - 1000;
{
  const { merged } = foldIn({ together: P({ saved: { a: { addedAt: T } }, updatedAt: 5 }) },
    { together: P({ saved: { b: { addedAt: T } }, updatedAt: 4 }) });
  check('both phones\' saves survive, even from the older copy', Boolean(merged.together.saved.a && merged.together.saved.b));
}
{
  const { merged } = foldIn({ p1: P({ saved: { a: { addedAt: T } } }) }, { p1: P({ gone: { a: T + 10 }, updatedAt: 9 }) });
  check('a removal removes it from the household', !merged.p1.saved.a && merged.p1.gone.a === T + 10);
}
{
  const { merged } = foldIn({ p1: P({ services: ['Netflix'], taste: { explicit: {} }, updatedAt: 1 }) },
    { p1: P({ services: ['Hulu'], taste: { explicit: { queer: 1 } }, tonight: null, updatedAt: 2 }) });
  check('services and taste follow the newer phone', merged.p1.services[0] === 'Hulu' && merged.p1.taste.explicit.queer === 1);
}
{
  const many = Object.fromEntries(Array.from({ length: 1600 }, (_, i) => [`k${i}`, { addedAt: i }]));
  check('over the limit, the newest are kept', Boolean(cleanProfile(P({ saved: many })).saved.k1599));
}
console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
