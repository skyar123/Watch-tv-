import { memo, useRef, useState, useCallback } from 'react';
import { Bookmark, BookmarkCheck, EyeOff, Info, Sparkles, Heart, X, Check } from 'lucide-react';
import TrailerLayer from './TrailerLayer.jsx';
import { StatusBadge, ProviderRow, HoursChip, Unknown } from './bits.jsx';
import { useSwipe } from '../lib/useSwipe.js';
import { ratingOf, saySample } from '../lib/votes.js';

/**
 * One show, one screen.
 *
 * Layering, bottom to top:
 *   1. backdrop image  — always present, so a blocked or slow embed degrades to
 *                        a still rather than a black rectangle
 *   2. trailer         — only when this card is the centred one
 *   3. gradient        — the thing that makes white text legible over any frame
 *   4. content
 */
function FeedCard({
  show, active, enriched, trailerKey, availability, time,
  muted, onToggleMute, onOpen, onSave, onHide, saved, index,
  watched, loved, onWatched, onLoved,
}) {
  const backdrop = enriched?.backdrop || show.backdrop || show.poster;
  const year = show.premiered?.slice(0, 4);

  const swipe = useSwipe({
    onLike: () => onSave(show, { viaSwipe: true }),
    onHide: () => onHide(show),
    enabled: active,
  });

  /**
   * Double-tap to heart, the way every video app does it.
   *
   * It used to call swipe.trigger('like'), which runs the fly-off animation and
   * throws the card off the side of the screen. That is right for a swipe and
   * wrong for a double-tap: you meant to mark this one, not to move on from it.
   * Now it hearts in place, bursts, and leaves you looking at the show you just
   * said you liked.
   */
  const lastTap = useRef(0);
  const tapTimer = useRef(0);
  const [burst, setBurst] = useState(0);

  const heartIt = useCallback(() => {
    setBurst(n => n + 1);
    if (!saved) onSave(show, { viaSwipe: false, viaDoubleTap: true });
  }, [saved, onSave, show]);

  const onCardTap = () => {
    // A drag ends in a click too. Without this, pulling the feed upwards with
    // a finger on the artwork opened the detail sheet instead of scrolling,
    // which made the whole card feel like it was fighting back.
    if (swipe.wasDrag()) return;
    const now = Date.now();
    if (now - lastTap.current < 300) {
      lastTap.current = 0;
      clearTimeout(tapTimer.current);       // cancel the pending single-tap open
      heartIt();
      return;
    }
    lastTap.current = now;
    clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => {
      if (lastTap.current) { lastTap.current = 0; onOpen(show); }
    }, 300);
  };

  return (
    <section
      className="feed-card relative h-screen-d w-full overflow-hidden bg-ink-950"
      aria-label={show.name}
      // pan-y hands vertical scrolling to the browser and reserves horizontal
      // for the swipe. Without it iOS claims the whole gesture.
      style={{ touchAction: 'pan-y' }}
      {...swipe.handlers}
    >
      <div
        className="absolute inset-0"
        style={{
          transform: `translateX(${swipe.dx}px) rotate(${swipe.rotation}deg) scale(${swipe.scale})`,
          transition: swipe.dx === 0 || swipe.flying
            ? 'transform .24s cubic-bezier(.2,.9,.3,1)' : 'none',
        }}
      >
      {backdrop ? (
        <img
          src={backdrop}
          alt=""
          className="absolute inset-0 h-full w-full object-cover no-drag"
          // The first two cards are what the user sees on open; everything else
          // waits, so a long scroll does not fetch fifty backdrops at once.
          loading={index < 2 ? 'eager' : 'lazy'}
          // React 18 passes this through only in lowercase; the camelCase form
          // lands in the DOM as an unknown attribute and warns.
          fetchpriority={index === 0 ? 'high' : 'auto'}
          decoding="async"
          draggable="false"
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center bg-ink-800">
          <span className="px-8 text-center text-sm text-haze-400">
            No artwork for {show.name}
          </span>
        </div>
      )}

      <TrailerLayer
        videoKey={trailerKey}
        active={active}
        muted={muted}
        onToggleMute={onToggleMute}
      />

      {/* Legibility floor. The top scrim keeps the status bar readable. */}
      <div className="pointer-events-none absolute inset-0
                      bg-gradient-to-t from-black/95 via-black/35 to-black/45" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3
                      bg-gradient-to-t from-black via-black/70 to-transparent" />

      {/* Swipe feedback. A wash of colour plus a stamp, both keyed to how close
          the gesture is to committing, so you can feel where the line is and
          back out before you cross it. */}
      {swipe.direction && (
        <>
          <div
            className={`pointer-events-none absolute inset-0 ${
              swipe.direction === 'like' ? 'bg-mint' : 'bg-pop'}`}
            style={{ opacity: swipe.progress * 0.22 }}
            aria-hidden="true"
          />
          <div
            className={`pointer-events-none absolute top-1/3 flex items-center gap-2
              rounded-2xl border-[3px] px-4 py-2 text-2xl font-black uppercase tracking-wider
              ${swipe.direction === 'like'
                ? 'left-7 -rotate-12 border-mint text-mint'
                : 'right-7 rotate-12 border-pop text-pop'}`}
            style={{ opacity: Math.min(1, swipe.progress * 1.4) }}
            aria-hidden="true"
          >
            {swipe.direction === 'like' ? <Heart size={26} fill="currentColor" /> : <X size={26} />}
            {swipe.direction === 'like' ? 'Save' : 'Nope'}
          </div>
        </>
      )}

      {/* Whole-card tap opens the detail sheet; double-tap saves. The buttons
          stop propagation. */}
      <button
        type="button"
        onClick={onCardTap}
        className="absolute inset-0 z-10"
        aria-label={`Open details for ${show.name}`}
      />

      {/* The heart burst. Purely decorative and never in the way of a tap. */}
      {burst > 0 && (
        <div key={burst}
             className="pointer-events-none absolute inset-0 z-40 grid place-items-center">
          <Heart className="animate-burst text-white drop-shadow-2xl" size={132} fill="currentColor" />
        </div>
      )}

      {/*
        The action rail.

        Buttons rather than gestures carry the weight here. A swipe is a lovely
        thing when it lands and a mystery when it does not, and the honest
        report from using this on a real phone was that it did not. So every
        action has a labelled control you can hit without knowing a trick, and
        the swipe stays as a shortcut for when it works.

        Order is thumb order, not importance order: the bottom of the rail is
        where a thumb rests, so Not for me is there and it is the biggest thing
        on the screen, because skipping is the action you take most.
      */}
      {/* The offset lives in index.css, not here: an inline style beats a media
          query, so setting `bottom` on the element made the landscape rules
          silently do nothing and the top of the rail ran off the screen. */}
      <div className="feed-rail absolute right-2.5 z-30 flex items-center gap-3">
        <RailButton onClick={() => onOpen(show)} label="Info">
          <Info size={20} />
        </RailButton>
        <RailButton
          onClick={() => onSave(show)}
          active={saved}
          label={saved ? 'Saved' : 'Save'}
        >
          {saved ? <BookmarkCheck size={20} /> : <Bookmark size={20} />}
        </RailButton>
        <RailButton
          onClick={() => onWatched?.(show)}
          active={watched}
          label={watched ? 'Watched' : 'Seen it'}
          tone="mint"
        >
          <Check size={20} />
        </RailButton>
        <RailButton
          onClick={() => onLoved?.(show)}
          active={loved}
          label={loved ? 'Loved' : 'Love it'}
          tone="rose"
        >
          <Heart size={20} fill={loved ? 'currentColor' : 'none'} />
        </RailButton>
        <RailButton
          onClick={() => swipe.trigger('hide')}
          label="Not for me"
          danger
          big
        >
          <X size={28} />
        </RailButton>
      </div>

      {/* Full-width and the same height as the text it holds, so it sits over
          the action rail's lower buttons. It must not eat their taps: nothing
          in here is interactive, so it stays transparent to the pointer. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-safe pb-safe">
        {/* mr-20 clears the rail, whose biggest button is 60px wide at right-2.5.
            At mr-16 the "Not for me" circle sat on top of the summary text.
            feed-caption drops that margin in landscape, where the rail moves
            out from beside the text and sits along the bottom instead. */}
        <div className="feed-caption mb-[4.75rem] mr-20 animate-rise">
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <StatusBadge show={show} tmdbExtra={enriched?.extra} ending={enriched?.ending} />
            {time && <HoursChip time={time} />}
          </div>

          <h2 className="text-shadow-soft text-[28px] font-bold leading-[1.1] tracking-tight">
            {show.name}
          </h2>

          <p className="text-shadow-soft mt-1 text-[12.5px] text-haze-200">
            {[year, show.network, show.genres?.slice(0, 2).join(' · ')].filter(Boolean).join('  ·  ')}
            {/* The real rating, with how many people are behind it. A 9.2 from
                41 voters and a 9.2 from 2.7 million looked identical before,
                and one of them was Nation's Dumbest sitting at the top of the
                feed on 269 votes. */}
            {(() => {
              const r = ratingOf(show);
              if (!r) return null;
              return (
                <span className="ml-2 text-gold">
                  ★ {r.value.toFixed(1)}
                  {r.votes != null && (
                    <span className="ml-1 text-[11px] text-haze-400">{saySample(r.votes)}</span>
                  )}
                </span>
              );
            })()}
          </p>

          {show.summary && (
            <p className="text-shadow-soft mt-2 line-clamp-2 text-[13px] leading-snug text-haze-200/90">
              {show.summary}
            </p>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <ProviderRow availability={availability} compact />
          </div>

          {/* Why this card, in this order. The feed is curated per person, and
              a curated order that will not say why is just an opaque ranking. */}
          {show._why && (
            <p className="text-shadow-soft mt-2 flex items-start gap-1.5 text-[12px]
                          leading-snug text-mint/90">
              <Sparkles size={12} className="mt-0.5 shrink-0" />
              <span>
                {show._why}
                {show._confidence === 'guessing' && (
                  <span className="ml-1 text-haze-400">(early guess — still learning you)</span>
                )}
              </span>
            </p>
          )}

          {!trailerKey && active && (
            <p className="mt-2">
              <Unknown>
                {!enriched?.trailerDone
                  ? 'Finding a trailer…'
                  : ({
                      no_trailer_found: 'No trailer found for this one',
                      youtube_rate_limited: 'Trailer lookups are rate limited right now — pull to refresh shortly',
                      trailer_unreachable: 'Could not reach the trailer service',
                      tmdb_key_missing: 'No trailer — TMDB key not set on this deploy',
                      no_youtube_video: 'No trailer on TMDB for this one',
                      no_tmdb_match: 'No trailer — could not match this show',
                      // An unmapped reason must still read as finished, not as
                      // work in progress.
                    }[enriched.trailerReason] ?? `No trailer (${enriched.trailerReason || 'unknown reason'})`)}
              </Unknown>
            </p>
          )}

          {/* A searched trailer is a good guess, not a fact. TMDB's is a fact.
              One short line here so a wrong video reads as a guess; the matched
              video's title and channel are on the detail sheet, where there is
              room for them. */}
          {trailerKey && active && enriched?.trailerSource === 'youtube-search' &&
           enriched.trailerConfidence !== 'high' && (
            <p className="mt-1.5">
              <Unknown>Trailer matched by search, not confirmed</Unknown>
            </p>
          )}
        </div>
      </div>

      {/* Told once, on the first card only, then never again. */}
      {index === 0 && active && !saved && (
        <p className="pointer-events-none absolute inset-x-0 z-20 text-center text-[11px]
                      text-white/45"
           style={{ bottom: 'calc(env(safe-area-inset-bottom) + 4.4rem)' }}>
          double-tap to love · or use the buttons
        </p>
      )}
      </div>
    </section>
  );
}

/**
 * One rail control, with its name written under it.
 *
 * The label is not decoration. An unlabelled circle of glyphs is a puzzle, and
 * the whole reason this rail exists is that the gesture version of these
 * actions was not discoverable. Every one is at least 44pt; "Not for me" is
 * 60pt because it is the one you reach for most and the one that should never
 * take two attempts.
 */
function RailButton({ children, onClick, label, active, danger, big, tone }) {
  const colour = active
    ? tone === 'rose' ? 'border-rose-400/50 bg-rose-400/20 text-rose-300'
    : tone === 'mint' ? 'border-mint/50 bg-mint/20 text-mint'
                      : 'border-gold/50 bg-gold/20 text-gold'
    : danger ? 'border-rose-400/30 bg-rose-500/15 text-rose-200'
             : 'border-white/15 text-white';
  return (
    <button
      type="button"
      onClick={e => { e.stopPropagation(); onClick(); }}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : Boolean(active)}
      className="flex flex-col items-center gap-0.5 active:scale-90 transition"
    >
      <span className={`grid place-items-center rounded-full glass border ${colour}
                        ${big ? 'h-[3.75rem] w-[3.75rem]' : 'h-11 w-11'}`}>
        {children}
      </span>
      <span className={`text-shadow-soft text-[10px] font-medium leading-none
                        ${danger ? 'text-rose-200' : active ? 'text-white' : 'text-haze-200'}`}>
        {label}
      </span>
    </button>
  );
}

export default memo(FeedCard);
