import { useEffect, useMemo, useState } from 'react';
import { Tv, Loader2 } from 'lucide-react';
import { getJSON, ago } from '../lib/api.js';
import { VideoBox } from './Videos.jsx';

const bare = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * New trailers from the networks' own YouTube channels, tied to shows here.
 *
 * Matched on the exact title only. Several shows can share a name, and a new
 * trailer is for the current one, so the most recent wins.
 */
export default function TrailerDrops({ catalogue, mineKeys, onOpen }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let dead = false;
    getJSON('/api/drops', { timeoutMs: 25000 }).then(r => { if (!dead) setData(r.data); })
      .catch(() => { if (!dead) setData({ items: [], error: true }); });
    return () => { dead = true; };
  }, []);

  const byName = useMemo(() => {
    const m = new Map();
    for (const s of catalogue) {
      const k = bare(s.name), old = m.get(k);
      if (!old || String(s.premiered || 0) > String(old.premiered || 0)) m.set(k, s);
    }
    return m;
  }, [catalogue]);

  if (!data) {
    return (
      <p className="flex items-center gap-2 py-8 text-[13px] text-haze-400">
        <Loader2 size={16} className="animate-spin" />Asking the channels...
      </p>
    );
  }
  const items = data.items.map(i => ({ ...i, match: byName.get(bare(i.show)) }))
    .sort((a, b) => mineKeys.has(b.match?.key) - mineKeys.has(a.match?.key) || b.at - a.at)
    .slice(0, 40);
  const down = (data.sources || []).filter(s => !s.ok);
  return (
    <div className="space-y-5">
      {items.length === 0 && (
        <p className="py-8 text-center text-[13px] text-haze-400">
          {data.error ? 'YouTube could not be reached. Try again in a minute.' : 'No new trailers right now.'}
        </p>
      )}
      {items.map(i => (
        <article key={i.id}>
          <VideoBox id={i.id} title={i.title} label="Play" className="rounded-2xl" />
          <p className="mt-2 text-[14px] font-semibold leading-snug">{i.title}</p>
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-[12px] text-haze-400">
              {i.channel} · {ago(Date.now() - i.at)}
            </p>
            {i.match && (
              <button type="button" onClick={() => onOpen(i.match)}
                      className={`tap shrink-0 gap-1 text-[12.5px] font-medium
                        ${mineKeys.has(i.match.key) ? 'text-mint' : 'text-haze-200'}`}>
                <Tv size={13} /><span className="max-w-[11rem] truncate">{i.match.name}</span>
              </button>
            )}
          </div>
        </article>
      ))}
      {down.length > 0 && (
        <p className="text-[11px] text-gold">Not answering right now: {down.map(s => s.name).join(', ')}.</p>
      )}
    </div>
  );
}
