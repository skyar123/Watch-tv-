import { useEffect, useRef, useState } from 'react';
import { Flame, Clapperboard, Star, Mic, MessageCircle, Newspaper, Play, Sparkles, ChevronDown,
         ExternalLink, Tv, ThumbsUp, ThumbsDown, Bookmark } from 'lucide-react';
import { ago } from '../lib/api.js';
import { youTubeId, voiceName, spoils } from '../lib/goss.js';

/** A colour and a word each, so you know what you are looking at before reading it. */
export const KINDS = {
  beef:    { label: 'Beef',     Icon: Flame,         pill: 'bg-rose-600 text-white',        glow: 'from-rose-500/20' },
  trailer: { label: 'Trailers', Icon: Clapperboard,  pill: 'bg-indigo-500 text-white',      glow: 'from-indigo-500/20' },
  review:  { label: 'Reviews',  Icon: Star,          pill: 'bg-amber-400 text-ink-950',     glow: 'from-amber-500/20' },
  pod:     { label: 'Heard it', Icon: Mic,           pill: 'bg-emerald-400 text-ink-950',   glow: 'from-emerald-500/20' },
  buzz:    { label: 'Buzz',     Icon: MessageCircle, pill: 'bg-sky-400 text-ink-950',       glow: 'from-sky-500/20' },
};
const heat = n => (n >= 1000 ? `${(n / 1000).toFixed(n >= 1e4 ? 0 : 1)}k` : n);
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return null; } };

/**
 * The picture, full width. A video is a still until it is pressed, and goes
 * back to being one when it leaves the screen, so nothing talks from three
 * cards up.
 */
function Media({ b, video, playing, onPlay, onStop }) {
  const [src, setSrc] = useState(video ? `https://i.ytimg.com/vi/${video}/hq720.jpg` : b.image);
  const [dead, setDead] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!playing || !box.current) return undefined;
    const w = new IntersectionObserver(([e]) => { if (!e.isIntersecting) onStop(); }, { threshold: 0.25 });
    w.observe(box.current);
    return () => w.disconnect();
  }, [playing, onStop]);
  const fail = () => (src !== b.image && b.image ? setSrc(b.image) : setDead(true));
  if (dead && !video) return null;
  return (
    <div ref={box} className="relative aspect-video w-full overflow-hidden bg-ink-800">
      {playing ? (
        <iframe title={b.title} className="absolute inset-0 h-full w-full border-0"
                src={`https://www.youtube-nocookie.com/embed/${video}?autoplay=1&playsinline=1&rel=0`}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin" />
      ) : (
        <>
          {!dead && <img src={src} alt="" loading="lazy" decoding="async" onError={fail}
               // YouTube answers a missing still with a tiny grey one, not an error.
               onLoad={e => { if (video && e.currentTarget.naturalWidth <= 120) fail(); }}
               className="h-full w-full object-cover no-drag" />}
          {video && (
            <button type="button" onClick={onPlay} aria-label={`Play ${b.title}`}
                    className="absolute inset-0 z-10 grid place-items-center bg-gradient-to-t from-black/50 to-transparent">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-white/90 text-ink-950 shadow-lg">
                <Play size={24} fill="currentColor" className="ml-0.5" />
              </span>
            </button>
          )}
        </>
      )}
    </div>
  );
}

export default function GossCard({ b, fresh, read, kept, playing, onPlay, onStop, onRead, onKeep, onMore, onLess,
                                   mineKeys, homeFor, onOpenShow }) {
  const [also, setAlso] = useState(false);
  const [noted, setNoted] = useState(false);
  const kind = KINDS[b.kind] || KINDS.buzz;
  const post = b.channel === 'bluesky', video = youTubeId(b.link);
  const hero = Boolean(video || (b.channel === 'press' && b.image));
  const outside = post && b.outside ? host(b.outside) : null;
  const top = b.shows?.[0]?.show;
  // A headline with no picture borrows the poster of the show it is about.
  const side = b.channel === 'pod' ? b.image : !hero && !post ? top?.poster : null;
  const who = voiceName(b);

  return (
    <article data-goss={b.kind} className="relative overflow-hidden rounded-2xl border border-white/10 bg-ink-900">
      {hero && <Media b={b} video={video} playing={playing} onPlay={onPlay} onStop={onStop} />}
      <div className="relative p-3">
        {!hero && <span aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b to-transparent ${kind.glow}`} />}
        <div className="relative mb-2 flex items-center gap-1.5 text-[11px]">
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${kind.pill}`}>
            <kind.Icon size={12} />{kind.label}
          </span>
          {fresh && <span className="h-2 w-2 shrink-0 rounded-full bg-pop" role="img" aria-label="New since you last looked" />}
          {b.heat > 0 && <span className="inline-flex items-center gap-0.5 font-bold text-pop-soft"><Flame size={12} />{heat(b.heat)}</span>}
          {b.also?.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-gold/15 px-1.5 py-0.5 font-bold text-gold">
              <Newspaper size={12} />{b.also.length + 1} outlets
            </span>
          )}
          {b.at && <span className="ml-auto shrink-0 text-haze-400">{ago(Date.now() - b.at)}</span>}
        </div>

        <div className="relative flex gap-3">
          {post && b.avatar && <img src={b.avatar} alt="" loading="lazy" onError={e => { e.currentTarget.hidden = true; }}
                                    className="h-9 w-9 shrink-0 rounded-full bg-ink-800 object-cover" />}
          <div className="min-w-0 flex-1">
            <p className="mb-0.5 truncate text-[11.5px] font-semibold text-haze-300">
              {who}
              {(b.note || b.tone === 'queer') && (
                <span className={`font-normal ${b.tone === 'queer' ? 'text-violet-300' : 'text-haze-400'}`}> · {b.note || 'Queer press'}</span>
              )}
            </p>
            <a href={b.link} target="_blank" rel="noreferrer" onClick={() => onRead(b)}
               onAuxClick={e => { if (e.button === 1) onRead(b); }}
               className={`text-[15px] leading-snug ${post ? 'line-clamp-6' : 'line-clamp-4'}
                 ${read ? 'font-medium text-haze-400' : 'font-semibold text-white'}`}>
              {b.title}
              {/* The whole card opens the story; everything else sits above this. */}
              <span className="absolute inset-0" aria-hidden="true" />
            </a>
            {b.summary && (
              <p className={`mt-1 line-clamp-2 text-[12.5px] leading-relaxed ${spoils(b) ? 'text-gold' : 'text-haze-300'}`}>
                {spoils(b) ? 'Spoilers inside.' : b.summary}
              </p>
            )}
            {b.reason && (
              <p className="mt-1.5 flex items-center gap-1 text-[11.5px] font-medium text-mint">
                <Sparkles size={12} className="shrink-0" /><span className="truncate">{b.reason}</span>
              </p>
            )}
          </div>
          {side && <img src={side} alt="" loading="lazy" onError={e => { e.currentTarget.hidden = true; }}
                        className={`shrink-0 rounded-lg bg-ink-800 object-cover ${b.channel === 'pod' ? 'h-16 w-16' : 'h-[84px] w-14'}`} />}
        </div>

        {post && b.image && <img src={b.image} alt="" loading="lazy" onError={e => { e.currentTarget.hidden = true; }}
                                 className="mt-2 aspect-video w-full rounded-xl bg-ink-800 object-cover" />}
        {outside && <p className="mt-1.5 flex items-center gap-1 text-[11.5px] text-haze-400"><ExternalLink size={12} />{outside}</p>}

        {(b.also?.length > 0 || b.shows?.length > 0) && (
          <div className="relative z-10 mt-1 flex flex-wrap gap-x-1.5">
            {(b.shows || []).slice(0, 2).map(h => (
              <ShowChip key={h.show.key} hit={h} yours={mineKeys.has(h.show.key)} home={homeFor(h.show)} onOpen={onOpenShow} />
            ))}
            {b.also?.length > 0 && (
              <button type="button" onClick={() => setAlso(!also)} aria-expanded={also}
                      className="tap max-w-full gap-1 text-[12px] font-semibold text-gold">
                <span className="truncate">{also ? 'Hide the rest' : `Also on this: ${b.also.slice(0, 2).map(r => r.source).join(', ')}${b.also.length > 2 ? ` +${b.also.length - 2}` : ''}`}</span>
                <ChevronDown size={13} className={`shrink-0 transition-transform ${also ? 'rotate-180' : ''}`} />
              </button>
            )}
          </div>
        )}
        {also && (
          <ul className="relative z-10 space-y-2 border-l-2 border-gold/40 pl-3">
            {b.also.map(r => (
              <li key={r.link}>
                <a href={r.link} target="_blank" rel="noreferrer" onClick={() => onRead(r)} className="block py-1">
                  <span className="text-[11.5px] font-semibold text-haze-400">{r.source}</span>
                  <span className="block text-[13px] leading-snug text-haze-200">{r.title}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="relative z-10 flex items-center border-t border-white/[.07] px-1.5">
        <button type="button" onClick={() => { onMore(b); setNoted(true); }} aria-label={`More from ${who}`}
                className={`tap gap-1.5 px-2.5 text-[12px] font-semibold ${noted ? 'text-mint' : 'text-haze-300'}`}>
          <ThumbsUp size={15} fill={noted ? 'currentColor' : 'none'} />{noted ? 'Noted' : 'More'}
        </button>
        <button type="button" onClick={() => onLess(b)} aria-label={`Less from ${who}`}
                className="tap gap-1.5 px-2.5 text-[12px] font-semibold text-haze-300">
          <ThumbsDown size={15} />Less
        </button>
        <button type="button" onClick={() => onKeep(b)} aria-pressed={kept}
                aria-label={kept ? 'Remove from saved stories' : 'Save this story to read later'}
                className={`tap ml-auto ${kept ? 'text-mint' : 'text-haze-300'}`}>
          <Bookmark size={17} fill={kept ? 'currentColor' : 'none'} />
        </button>
      </div>
    </article>
  );
}

/**
 * The show a story is about, and where it lives. The label says how the match
 * was made: a title the publication put in quotes and a show from your own
 * list are different evidence.
 */
function ShowChip({ hit, yours, home, onOpen }) {
  const { show, how, where } = hit;
  const why = how === 'quoted' ? `${show.name} is named in the ${where}`
    : `${show.name} is on your list and named in the ${where}`;
  return (
    <button type="button" title={why} aria-label={why} onClick={() => onOpen(show)} className="tap max-w-full">
      <span className={`flex min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold
        ${yours ? 'border-mint/40 bg-mint/10 text-mint' : 'border-white/15 bg-white/[.06] text-haze-200'}`}>
        <Tv size={12} className="shrink-0" /><span className="truncate">{show.name}</span>
        {home && <span className={`shrink-0 font-normal ${home.mine ? 'text-white' : 'text-haze-400'}`}>{home.name}</span>}
      </span>
    </button>
  );
}
