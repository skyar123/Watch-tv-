import { useMemo } from 'react';
import { Info } from 'lucide-react';
import { useStore, minds } from '../lib/store.js';
import { learnTags, ratingsOf, tagScore, headsUp } from '../lib/tags.js';

/** Why this is or is not your kind of show, and what to know before pressing play. */
export default function TasteFit({ show, compact = false }) {
  const state = useStore();
  const models = useMemo(() => minds()
    .map(p => learnTags(ratingsOf(p), p.taste?.tags)).filter(m => m.mass >= 5), [state]);
  const fit = models.map(m => tagScore(show, m)).filter(Boolean);
  const notes = headsUp(show);
  if (!fit.length && (compact || !notes)) return null;
  return (
    <div className={compact ? 'mb-2' : 'mb-4'}>
      {fit.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {fit[0].why.filter(x => Math.abs(x.w) > 0.1).slice(0, compact ? 2 : 3).map(x => (
            <span key={x.tag} className={`rounded-full border ${compact ? 'px-2.5 py-1 text-[12.5px]' : 'px-3 py-1.5 text-[13px]'}
              ${x.w > 0 ? 'border-mint/35 bg-mint/10 text-mint' : 'border-pop/35 bg-pop/10 text-pop-soft'}`}>
              {x.w > 0 ? '+' : '−'} {x.label}
            </span>
          ))}
          <span className={`rounded-full border border-white/15 text-haze-200
            ${compact ? 'px-2.5 py-1 text-[12.5px]' : 'px-3 py-1.5 text-[13px]'}`}>
            Taste score {Math.min(...fit.map(f => f.score))}{!fit[0].sure && ', roughly'}
          </span>
        </div>
      )}
      {notes && !compact && (
        <p className="mt-2 flex items-start gap-2 text-[14px] leading-snug text-gold">
          <Info size={16} className="mt-0.5 shrink-0" />Heads up: {notes}.
        </p>
      )}
    </div>
  );
}
