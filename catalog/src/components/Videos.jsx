import { useEffect, useState } from 'react';
import { Play, ExternalLink, ShieldCheck } from 'lucide-react';
import { fetchTrailer } from '../lib/tmdb.js';
import { getJSON } from '../lib/api.js';

/**
 * YouTube, inside the app.
 *
 * Nothing is loaded from YouTube until it is tapped. That is quicker on a
 * phone, it costs no data for a video nobody asked for, and because the tap is
 * a real gesture the browser lets it play with sound.
 */
export function VideoBox({ id, title, poster, label = 'Play', className = '' }) {
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(false); }, [id]);
  return (
    <div className={`relative aspect-video w-full overflow-hidden bg-ink-800 ${className}`}>
      {on ? (
        <iframe
          title={title} className="absolute inset-0 h-full w-full border-0"
          src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <button type="button" onClick={() => setOn(true)} aria-label={`${label}: ${title}`}
                className="absolute inset-0 h-full w-full">
          <img src={poster || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt=""
               className="h-full w-full object-cover no-drag" />
          <span className="absolute inset-0 bg-gradient-to-t from-ink-950/70 to-transparent" />
          <span className="absolute left-1/2 top-1/2 grid h-14 w-14 -translate-x-1/2 -translate-y-1/2
                           place-items-center rounded-full bg-white text-ink-950">
            <Play size={24} fill="currentColor" className="ml-0.5" />
          </span>
        </button>
      )}
    </div>
  );
}

/** The trailer for a show: undefined while asking, null when there is not one. */
export function useTrailer(show) {
  const [t, setT] = useState(undefined);
  useEffect(() => {
    let dead = false;
    setT(undefined);
    if (show) {
      fetchTrailer({ name: show.name, premiered: show.premiered })
        .then(r => { if (!dead) setT(r.key ? r : null); });
    }
    return () => { dead = true; };
  }, [show?.key]);
  return t;
}

const views = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M views`
  : n >= 1e3 ? `${Math.round(n / 1e3)}K views` : n ? `${n} views` : null);

/** What people who watched it say. Ending explainers and recaps are left out. */
export function Reviews({ show }) {
  const [state, setState] = useState(null);
  const [open, setOpen] = useState(null);
  useEffect(() => {
    let dead = false;
    setState(null); setOpen(null);
    const qs = new URLSearchParams({ name: show.name });
    if (show.premiered) qs.set('year', show.premiered.slice(0, 4));
    getJSON(`/api/videos?${qs}`)
      .then(r => { if (!dead) setState(r.data); })
      .catch(() => { if (!dead) setState({ items: [], reason: 'unreachable' }); });
    return () => { dead = true; };
  }, [show.key]);

  const search = `https://www.youtube.com/results?search_query=${
    encodeURIComponent(`${show.name} review no spoilers`)}`;
  if (!state) return <p className="text-[12.5px] text-haze-400">Looking for reviews...</p>;
  return (
    <div>
      {state.items.length === 0 && (
        <p className="text-[12.5px] leading-snug text-haze-400">
          {state.reason ? 'YouTube did not answer just now.'
                        : 'No review found that is clearly about this show.'}
        </p>
      )}
      <ul className="space-y-2">
        {state.items.slice(0, 3).map(v => (
          <li key={v.id} className="overflow-hidden rounded-xl border border-white/10 bg-white/[.03]">
            {open === v.id && <VideoBox id={v.id} title={v.title} />}
            <button type="button" onClick={() => setOpen(open === v.id ? null : v.id)}
                    aria-expanded={open === v.id}
                    className="flex w-full items-center gap-3 p-2 text-left active:bg-white/[.06]">
              {open !== v.id && (
                <img src={`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt="" loading="lazy"
                     className="h-[54px] w-24 shrink-0 rounded-lg object-cover no-drag" />
              )}
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[13px] font-medium leading-snug">{v.title}</span>
                <span className="mt-0.5 block truncate text-[11px] text-haze-400">
                  {[v.channel, v.duration, views(v.views)].filter(Boolean).join(' · ')}
                </span>
                {v.spoilerFree && (
                  <span className="mt-0.5 flex items-center gap-1 text-[11px] text-mint">
                    <ShieldCheck size={11} />Says it is spoiler free
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <a href={search} target="_blank" rel="noreferrer"
         className="tap mt-1 gap-1 text-[12px] text-mint">
        More on YouTube <ExternalLink size={12} />
      </a>
    </div>
  );
}
