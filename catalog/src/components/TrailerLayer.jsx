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

/**
 * Learned the first time the browser stops a trailer because we turned its
 * sound on without a tap. From then on no card tries: it plays quietly and
 * offers the sound, instead of stuttering on every single one.
 */
let soundNeedsTap = false;

export default function TrailerLayer({ videoKey, active, muted, onToggleMute, onState }) {
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  /** The browser refused to unmute, so the UI must not pretend otherwise. */
  const [blocked, setBlocked] = useState(false);
  /** We have turned this player's sound on. A pause after that is about the sound. */
  const loud = useRef(false);
  const [phase, setPhase] = useState('idle');   // idle | loading | playing | paused | failed
  /** Asked to play, and nothing happened. See the watchdog below. */
  const [stalled, setStalled] = useState(false);
  /** YouTube draws its own title and buttons for the first seconds. The still stays up over them. */
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setShown(false);
    if (phase !== 'playing') return;
    const t = setTimeout(() => setShown(true), 3400);
    return () => clearTimeout(t);
  }, [phase, videoKey]);
  /** Bumped to force the player to be built again from scratch. */
  const [retry, setRetry] = useState(0);
  /** Refusals so far for this video. YouTube turns down a good one now and then. */
  const refused = useRef(0);
  useEffect(() => { refused.current = 0; }, [videoKey, active]);

  useEffect(() => {
    if (!active || !videoKey) return;
    let cancelled = false;
    let player = null;
    let rescues = 0, rescue = 0;
    loud.current = false;
    setBlocked(false);
    setPhase('loading');

    /**
     * Nobody can pause a trailer here: there is no control for it. So a pause
     * is always the browser's doing, nearly always iOS objecting to sound that
     * no tap asked for. Go back to silent, which it allows, and carry on.
     */
    const paused = target => {
      setPhase('paused');
      if (document.hidden) return;             // picked up again on return
      if (loud.current) { soundNeedsTap = true; loud.current = false; setBlocked(true); }
      if (rescues++ >= 3) { setStalled(true); return; }
      clearTimeout(rescue);
      rescue = setTimeout(() => {
        if (cancelled) return;
        try { target.mute(); target.playVideo(); } catch { /* gone */ }
      }, 120);
    };
    const onReturn = () => {
      if (document.hidden || cancelled) return;
      rescues = 0;
      const p = playerRef.current;
      try { if (p && p.getPlayerState?.() !== window.YT.PlayerState.PLAYING) paused(p); } catch { /* gone */ }
    };
    document.addEventListener('visibilitychange', onReturn);

    loadYouTubeAPI().then(YT => {
      if (cancelled || !hostRef.current) return;
      player = new YT.Player(hostRef.current, {
        videoId: videoKey,
        // A second try goes to the other address, which often says yes.
        host: refused.current % 2 ? 'https://www.youtube.com' : 'https://www.youtube-nocookie.com',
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
            else if (e.data === window.YT.PlayerState.PAUSED) paused(e.target);
            // A looped single video can still fire ENDED on some clients.
            if (e.data === window.YT.PlayerState.ENDED) e.target.playVideo();
          },
          onError: () => {
            if (cancelled) return;
            // The same video can be refused once and play a second later, so
            // ask twice more before believing it. The still is up meanwhile.
            if (refused.current < 2) {
              refused.current++;
              clearTimeout(rescue);
              rescue = setTimeout(() => { if (!cancelled) setRetry(n => n + 1); }, 500 * refused.current);
              return;
            }
            setPhase('failed');
            onState?.('failed');
          },
        },
      });
    }).catch(() => { if (!cancelled) { setPhase('failed'); onState?.('failed'); } });

    return () => {
      cancelled = true;
      clearTimeout(rescue);
      document.removeEventListener('visibilitychange', onReturn);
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
    if (!p || phase !== 'playing') return;
    let timer = 0;
    try {
      if (muted) { p.mute(); loud.current = false; setBlocked(false); }
      else if (soundNeedsTap && !loud.current) setBlocked(true);
      else {
        loud.current = true;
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
    if (phase === 'failed') { setStalled(true); return; }
    const t = setTimeout(() => setStalled(true), 4500);
    return () => clearTimeout(t);
  }, [active, videoKey, phase]);

  /** Runs inside the tap itself, which is the only place iOS accepts it. */
  const tapSound = () => {
    const p = playerRef.current;
    if (muted || blocked) {
      loud.current = true;
      setBlocked(false);
      try { p?.unMute(); p?.setVolume?.(100); p?.playVideo(); } catch { /* gone */ }
      clearTimeout(soundCheck.current);
      soundCheck.current = setTimeout(() => {
        try { if (playerRef.current?.isMuted?.()) { loud.current = false; setBlocked(true); } } catch { /* gone */ }
      }, 500);
      if (muted) onToggleMute?.();
    } else onToggleMute?.();
  };
  const soundCheck = useRef(0);
  useEffect(() => () => clearTimeout(soundCheck.current), []);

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
    refused.current = 0;
    setRetry(n => n + 1);
  };

  if (!videoKey) return null;

  return (
    <>
      <div
        className={`trailer-frame pointer-events-none absolute inset-0 transition-opacity
                    ${shown && phase === 'playing' ? 'opacity-100 duration-700' : 'opacity-0 duration-0'}`}
        aria-hidden="true"
      >
        <div ref={hostRef} className="h-full w-full" />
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

      {(phase === 'playing' || phase === 'paused') && (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); tapSound(); }}
          // z-30 puts this above the card's full-bleed "open details" overlay
          // (z-10). Without it the mute toggle is painted under that button and
          // simply cannot be tapped.
          className="tap absolute bottom-2 right-2 z-30 rounded-full glass border border-white/15
                     text-white/90 active:scale-95 transition"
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
