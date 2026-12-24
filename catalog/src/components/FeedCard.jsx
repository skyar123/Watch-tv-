import { memo, useRef, useState, useCallback, useLayoutEffect } from 'react';
import { Bookmark, BookmarkCheck, Heart, Info, X, Check, Smile, Frown, Star } from 'lucide-react';
import TasteFit from './TasteFit.jsx';
import { useSwipe } from '../lib/useSwipe.js';
import { ratingOf, saySample } from '../lib/votes.js';
import { pickOf } from '../lib/picks.js';
import { estimateHours } from '../lib/rank.js';

/**
 * One show, one screen: the trailer on top, whole, then the case for it.
 *
 * It used to be a poster blown up to fill the phone with the text laid over it,
 * and a 16:9 trailer cropped to a tall sliver on top of that. Nothing was
 * readable and most of the picture was off the sides.
 */
function FeedCard({
  show, why, active, enriched, home, onDrag,
  onOpen, onSave, onHide, onRate, onWatched, saved, index,
}) {
  const wide = enriched?.backdrop || show.backdrop;
  const pick = pickOf(show);
  // The tags above already say the second half, and two lines did not fit a phone.
  const line = why?.replace(/(tend to love this), and .*$/, '$1');
  const [asking, setAsking] = useState(false);

  const swipe = useSwipe({
    onLike: () => onSave(show, { viaSwipe: true }),
    onHide: () => onHide(show),
    enabled: active,
  });

  const moved = {
    transform: swipe.dx || swipe.flying
      ? `translateX(${swipe.dx}px) rotate(${swipe.rotation}deg) scale(${swipe.scale})` : '',
    transition: swipe.dx === 0 || swipe.flying ? 'transform .24s cubic-bezier(.2,.9,.3,1)' : 'none',
  };
  // The one trailer player floats over whichever card is up, so it is told to lean too.
  useLayoutEffect(() => { if (active) onDrag?.(moved); }, [active, moved.transform, moved.transition, onDrag]);

  const lastTap = useRef(0);
  const tapTimer = useRef(0);
  const [burst, setBurst] = useState(0);
  const heartIt = useCallback(() => {
    setBurst(n => n + 1);
    if (!saved) onSave(show, { viaSwipe: false, viaDoubleTap: true });
  }, [saved, onSave, show]);

  const onCardTap = () => {
    // A drag ends in a click too, and must not open the sheet.
    if (swipe.wasDrag()) return;
    const now = Date.now();
    clearTimeout(tapTimer.current);
    if (now - lastTap.current < 300) { lastTap.current = 0; heartIt(); return; }
    lastTap.current = now;
    tapTimer.current = setTimeout(() => {
      if (lastTap.current) { lastTap.current = 0; onOpen(show); }
    }, 300);
  };

  const r = ratingOf(show);
  const hours = estimateHours(show)?.hours;
  const meta = [show.premiered?.slice(0, 4), show.genres?.slice(0, 2).join(', '),
    show.averageRuntime && `${show.averageRuntime} min`,
    hours && `${Math.max(1, Math.round(hours))} hours in all`].filter(Boolean).join(' · ');

  return (
    <section
      className="feed-card relative h-screen-d w-full overflow-hidden bg-ink-950"
      aria-label={show.name}
      // pan-y hands vertical scrolling to the browser and keeps horizontal for the swipe.
      style={{ touchAction: 'pan-y' }}
      {...swipe.handlers}
    >
      <div
        className="feed-body absolute inset-0"
        style={moved}
      >
        <div className="feed-media relative overflow-hidden bg-ink-900">
          {show.poster && (
            <>
              <img src={show.poster} alt="" aria-hidden="true" decoding="async" draggable="false"
                   className="absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-xl no-drag" />
              {!wide && (
                <img src={show.poster} alt="" decoding="async" draggable="false"
                     className="absolute inset-0 m-auto h-full object-contain py-2 no-drag" />
              )}
            </>
          )}
          {wide && (
            <img src={wide} alt="" decoding="async" draggable="false"
                 loading={index < 2 ? 'eager' : 'lazy'}
                 className="absolute inset-0 h-full w-full animate-fade-in object-cover no-drag" />
          )}
        </div>

        <button type="button" onClick={onCardTap} className="absolute inset-0 z-10"
                aria-label={`Open details for ${show.name}`} />

        <div className="feed-text pointer-events-none min-h-0 overflow-hidden px-safe pt-3">
          <p className="flex items-center gap-2 text-[13px] font-semibold">
            {home ? <span className="text-mint">{home.usually ? 'Usually on' : 'On'} {home.name}</span>
                  : <span className="text-haze-300">{show.network || 'Check where it streams'}</span>}
            {pick?.strength === 3 && (
              <span className="flex items-center gap-1 text-gold"><Star size={12} fill="currentColor" />Top pick</span>
            )}
            {saved && <span className="text-haze-300">Saved</span>}
          </p>
          <h2 className="mt-0.5 line-clamp-2 text-[27px] font-extrabold leading-[1.08] tracking-tight">{show.name}</h2>
          <p className="mt-1 text-[12.5px] text-haze-300">
            {meta}{r && <span className="text-gold"> · ★ {r.value.toFixed(1)}</span>}
            {r?.votes != null && r.votes < 5000 && <span className="text-haze-400"> from {saySample(r.votes)}</span>}
          </p>
          <p className={`mt-2.5 text-[15.5px] leading-snug text-white ${pick ? '' : 'line-clamp-3'}`}>
            {pick?.pitch || show.summary}
          </p>
          <div className="mt-3"><TasteFit show={show} compact /></div>
          {line && (
            <p className="line-clamp-2 text-[13px] leading-snug text-haze-300">
              {line.charAt(0).toUpperCase() + line.slice(1)}{/[.!?]$/.test(line) ? '' : '.'}
            </p>
          )}
        </div>

        <div className="feed-rail relative z-30">
          {asking ? (
            <>
              <Act onClick={() => onRate(show, 'loved')} label="Loved" tone="bg-pop text-ink-950"><Heart size={21} /></Act>
              <Act onClick={() => onRate(show, 'fine')} label="Fine"><Smile size={21} /></Act>
              <Act onClick={() => onRate(show, 'meh')} label="Meh"><Frown size={21} /></Act>
              <Act onClick={() => onWatched(show)} label="No opinion"><Check size={21} /></Act>
            </>
          ) : (
            <>
              <Act onClick={() => swipe.trigger('hide')} label="Not for me"><X size={23} /></Act>
              <Act onClick={() => setAsking(true)} label="Seen it"><Check size={21} /></Act>
              <Act onClick={() => onSave(show)} label={saved ? 'Saved' : 'Save'} pressed={saved}
                   tone={saved ? 'bg-mint/20 text-mint' : 'bg-white text-ink-950'}>
                {saved ? <BookmarkCheck size={21} /> : <Bookmark size={21} />}
              </Act>
              <Act onClick={() => onOpen(show)} label="Info"><Info size={21} /></Act>
            </>
          )}
        </div>

        {swipe.direction && (
          <div className={`pointer-events-none absolute top-1/2 z-40 flex items-center gap-2 rounded-2xl border-[3px]
              bg-ink-950/70 px-4 py-2 text-2xl font-black
              ${swipe.direction === 'like' ? 'left-7 -rotate-12 border-mint text-mint' : 'right-7 rotate-12 border-pop text-pop'}`}
               style={{ opacity: Math.min(1, swipe.progress * 1.4) }} aria-hidden="true">
            {swipe.direction === 'like' ? <Bookmark size={26} /> : <X size={26} />}
            {swipe.direction === 'like' ? 'Save' : 'Nope'}
          </div>
        )}
        {burst > 0 && (
          <div key={burst} className="pointer-events-none absolute inset-0 z-40 grid place-items-center">
            <Heart className="animate-burst text-white drop-shadow-2xl" size={132} fill="currentColor" />
          </div>
        )}
      </div>
    </section>
  );
}

/** One control with its name on it. Four across, so none is a stretch for a thumb. */
function Act({ children, onClick, label, pressed, tone = 'bg-white/[.1] text-white' }) {
  return (
    <button type="button" onClick={e => { e.stopPropagation(); onClick(); }} aria-label={label} aria-pressed={pressed}
            className={`flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-2xl text-[12px]
                        font-semibold transition active:scale-95 ${tone}`}>
      {children}{label}
    </button>
  );
}

export default memo(FeedCard);
