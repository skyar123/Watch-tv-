import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Play } from 'lucide-react';

/**
 * The autoplaying trailer behind a feed card.
 *
 * Rules baked in here:
 *
 *  • YouTube's terms require playback in their player, and TMDB gives us a
 *    YouTube key, so this is an IFrame API embed and not a raw video file.
 *  • iOS only permits inline autoplay when muted. `mute=1` and `playsinline=1`
 *    are not styling — without them the video simply never starts, or Safari
 *    takes it fullscreen. Unmuting is a user gesture, which is what the button
 *    is for.
 *  • The backdrop still renders underneath, always. If the embed is slow,
 *    blocked, region-locked or the show has no trailer at all, the card is a
 *    poster rather than a black box.
 *  • Only mount this for the centred card. The parent tears it down otherwise;
 *    a stack of decoding players is how a long scroll kills a phone.
 */

let apiPromise = null;
function loadYouTubeAPI() {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => reject(new Error('YouTube IFrame API blocked'));
    document.head.appendChild(s);
    setTimeout(() => reject(new Error('YouTube IFrame API timed out')), 12000);
  }).catch(err => { apiPromise = null; throw err; });
  return apiPromise;
}

export default function TrailerLayer({ videoKey, active, muted, onToggleMute, onState }) {
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  /** The browser refused to unmute, so the UI must not pretend otherwise. */
  const [blocked, setBlocked] = useState(false);
  const [phase, setPhase] = useState('idle');   // idle | loading | playing | failed
  /** Asked to play, and nothing happened. See the watchdog below. */
  const [stalled, setStalled] = useState(false);
  /** Bumped to force the player to be built again from scratch. */
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!active || !videoKey) return;
    let cancelled = false;
    let player = null;
    setPhase('loading');

    loadYouTubeAPI().then(YT => {
      if (cancelled || !hostRef.current) return;
      player = new YT.Player(hostRef.current, {
        videoId: videoKey,
        host: 'https://www.youtube-nocookie.com',
        playerVars: {
          autoplay: 1,
          mute: 1,               // required for iOS inline autoplay, full stop
          playsinline: 1,        // otherwise Safari goes fullscreen on play
          // The IFrame API talks to the embed over postMessage, and without an
          // origin it is free to refuse the handshake. When that happens
          // onReady never fires, so the card sits on its backdrop for ever with
          // no error: the exact "autoplay isn't working" shape, and the exact
          // thing a stubbed player in a test can never reproduce.
          origin: typeof location !== 'undefined' ? location.origin : undefined,
          enablejsapi: 1,
          controls: 0,
          loop: 1,
          playlist: videoKey,    // single-video loop needs the id repeated here
          modestbranding: 1,
          rel: 0,
          fs: 0,
          disablekb: 1,
          iv_load_policy: 3,
          cc_load_policy: 0,
        },
        events: {
          onReady: e => {
            if (cancelled) { e.target.destroy?.(); return; }
            playerRef.current = e.target;
            // Always start muted. iOS will refuse inline autoplay otherwise,
            // and a card that shows a still because it tried to start loud is
            // worse than one that plays quietly. The mute effect below then
            // tries to honour whatever the parent wants.
            e.target.mute();
            e.target.playVideo();
          },
          onStateChange: e => {
            if (cancelled) return;
            if (e.data === window.YT.PlayerState.PLAYING) { setPhase('playing'); onState?.('playing'); }
            // A looped single video can still fire ENDED on some clients.
            if (e.data === window.YT.PlayerState.ENDED) e.target.playVideo();
          },
          onError: () => {
            // Embedding disabled, region-locked, or the video is gone. The
            // backdrop underneath is already on screen, so just stop.
            if (!cancelled) { setPhase('failed'); onState?.('failed'); }
          },
        },
      });
    }).catch(() => { if (!cancelled) { setPhase('failed'); onState?.('failed'); } });

    return () => {
      cancelled = true;
      onState?.('idle');
      try { playerRef.current?.destroy?.(); } catch { /* already gone */ }
      try { player?.destroy?.(); } catch { /* not constructed yet */ }
      playerRef.current = null;
    };
  }, [videoKey, active, onState, retry]);

  /**
   * Mute is driven from the parent so only one card can ever be audible.
   *
   * WHY THIS CHECKS ITSELF. Unmuting is not a thing a page gets to decide. iOS
   * only honours it inside a user gesture, and every card after the first
   * builds its player programmatically as you scroll, so the unMute() call
   * lands outside any gesture and is silently ignored. The previous version
   * called unMute() and believed it: you turned the sound on, scrolled, and got
   * silence from a speaker icon that said the sound was on. The app was wrong
   * about its own state and there was no way to tell from looking at it.
   *
   * So the result is read back. If the player is still muted a moment later,
   * the button says "tap for sound" rather than claiming to be unmuted, which
   * is both true and tells you what to do about it.
   */
  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    let timer = 0;
    try {
      if (muted) { p.mute(); setBlocked(false); }
      else {
        p.unMute();
        p.setVolume?.(100);
        timer = setTimeout(() => {
          try { setBlocked(Boolean(playerRef.current?.isMuted?.())); } catch { /* gone */ }
        }, 350);
      }
    } catch { /* player torn down mid-flight */ }
    return () => { if (timer) clearTimeout(timer); };
  }, [muted, phase]);

  /**
   * DID IT ACTUALLY START?
   *
   * iOS refuses autoplay outright in Low Power Mode, in Low Data Mode, and when
   * Settings > Accessibility > Motion > Auto-Play Video Previews is off. None
   * of those are visible to the page: there is no event, no error, no flag to
   * read. The embed loads, sits at zero, and the card shows a still.
   *
   * That is what "the autoplay wasn't working" looks like from the sofa, and
   * the app had nothing to say about it and no way to start the video by hand.
   * A phone in Low Power Mode is not a broken app, but a card with no play
   * button is.
   *
   * So if nothing is playing a few seconds after the player was asked to start,
   * a Play button appears. Tapping it calls playVideo() from inside a real user
   * gesture, which every one of those settings does honour, and it is the one
   * thing that works no matter which of them is the cause.
   */
  useEffect(() => {
    setStalled(false);
    if (!active || !videoKey) return;
    if (phase === 'playing') return;
    const t = setTimeout(() => setStalled(true), 4500);
    return () => clearTimeout(t);
  }, [active, videoKey, phase]);

  /** Start it by hand. The gesture is the whole point. */
  const startByHand = () => {
    setStalled(false);
    const p = playerRef.current;
    try {
      if (p?.playVideo) { p.mute?.(); p.playVideo(); return; }
    } catch { /* fall through to a reload */ }
    // No player at all: the API never loaded or the handshake failed. Rebuild.
    // The nonce is what actually does it: the player effect keys on it, and
    // setting phase alone would not rebuild anything because phase is not one
    // of its dependencies.
    apiPromise = null;
    setRetry(n => n + 1);
  };

  if (!videoKey) return null;

  return (
    <>
      <div
        className={`pointer-events-none absolute inset-0 transition-opacity duration-700
                    ${phase === 'playing' ? 'opacity-100' : 'opacity-0'}`}
        aria-hidden="true"
      >
        {/* 16:9 scaled to cover a 9:19.5 phone. The overscan is deliberate:
            letterboxing a trailer inside a full-bleed card looks broken. */}
        <div className="absolute left-1/2 top-1/2 h-full w-full -translate-x-1/2 -translate-y-1/2
                        overflow-hidden">
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2
                          aspect-video w-[177.78vh] min-w-full">
            <div ref={hostRef} className="h-full w-full" />
          </div>
        </div>
      </div>

      {/* Nothing is playing and something should be. Say so, and offer the fix. */}
      {active && stalled && phase !== 'playing' && (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); startByHand(); }}
          className="absolute inset-x-0 top-1/2 z-30 mx-auto flex w-max -translate-y-1/2
                     flex-col items-center gap-2"
          aria-label="Play the trailer"
        >
          <span className="grid h-[4.5rem] w-[4.5rem] place-items-center rounded-full
                           glass border border-white/25 text-white active:scale-90 transition">
            <Play size={30} fill="currentColor" />
          </span>
          <span className="text-shadow-soft rounded-full glass px-2.5 py-1 text-[11px]
                           text-haze-200">
            {phase === 'failed' ? 'Trailer would not load. Tap to retry.' : 'Tap to play'}
          </span>
        </button>
      )}

      {phase === 'playing' && (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); onToggleMute?.(); }}
          // z-30 puts this above the card's full-bleed "open details" overlay
          // (z-10). Without it the mute toggle is painted under that button and
          // simply cannot be tapped.
          className="tap absolute right-3 z-30 rounded-full glass border border-white/15
                     text-white/90 active:scale-95 transition"
          style={{ top: 'calc(env(safe-area-inset-top) + 3.75rem)' }}
          aria-label={muted ? 'Turn the sound on'
                    : blocked ? 'Sound is blocked until you tap. Tap for sound.'
                    : 'Mute the trailer'}
        >
          {muted || blocked ? <VolumeX size={19} /> : <Volume2 size={19} />}
          {blocked && !muted && (
            <span className="ml-1 text-[10px] font-medium">tap for sound</span>
          )}
        </button>
      )}
    </>
  );
}
