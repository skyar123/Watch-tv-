import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Play } from 'lucide-react';

/**
 * The feed's trailer player. There is one, and it is kept.
 *
 *  • YouTube's terms require playback in their player, so this is an IFrame API
 *    embed. A new one per card cost a second or more of loading every time, so
 *    this one is handed the next video instead.
 *  • iOS only starts a video by itself when it is silent and inline: `mute=1`
 *    and `playsinline=1` are not styling.
 *  • iOS also PAUSES a video whose sound was turned on without a tap. Keeping
 *    the same player gives the sound its best chance of carrying over; when it
 *    does not, the video goes back to silent and the button offers the sound.
 *  • The card's own picture is always underneath, so slow, blocked or missing
 *    is a still and never a black box.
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

/** Learned the first time sound without a tap stops a video. After that, no card tries. */
let soundNeedsTap = false;

/** How long YouTube draws its own title and buttons over a video that has just begun. */
const CHROME_MS = 3200;

export default function TrailerLayer({ card, videoKey, muted, onToggleMute }) {
  const box = useRef(null);
  const [phase, setPhase] = useState('idle');   // idle | loading | playing | paused | failed
  const [shown, setShown] = useState(false);    // past YouTube's opening title
  const [stalled, setStalled] = useState(false);
  const [blocked, setBlocked] = useState(false); // sound is wanted and refused
  /** Everything the player's own callbacks need, which must never be a stale render's. */
  const m = useRef({ player: null, ready: false, want: null, started: false, loud: false,
                     refused: 0, rescues: 0, timers: new Set() }).current;
  const wantSound = useRef(false);
  wantSound.current = !muted;

  const later = useCallback((fn, ms) => {
    const t = setTimeout(() => { m.timers.delete(t); fn(); }, ms);
    m.timers.add(t);
  }, [m]);
  const calm = useCallback(() => { m.timers.forEach(clearTimeout); m.timers.clear(); }, [m]);

  /** Give up on the sound and keep the picture. */
  const quiet = useCallback(() => {
    if (m.loud) { soundNeedsTap = true; m.loud = false; setBlocked(true); }
    try { m.player.mute(); m.player.playVideo(); } catch { /* gone */ }
  }, [m]);

  const build = useCallback(key => {
    try { m.player?.destroy?.(); } catch { /* gone */ }
    m.player = null; m.ready = false; m.loud = false;
    loadYouTubeAPI().then(YT => {
      if (!box.current || m.player || !m.want) return;
      const host = document.createElement('div');
      box.current.replaceChildren(host);
      m.player = new YT.Player(host, {
        videoId: key,
        // A second try goes to the other address, which often says yes.
        host: m.refused % 2 ? 'https://www.youtube.com' : 'https://www.youtube-nocookie.com',
        width: '100%', height: '100%',
        playerVars: {
          autoplay: 1, mute: 1, playsinline: 1, controls: 0, modestbranding: 1, rel: 0, fs: 0,
          disablekb: 1, iv_load_policy: 3, cc_load_policy: 0, enablejsapi: 1,
          // Without it the embed may ignore us, and onReady never comes.
          origin: location.origin,
        },
        events: {
          onReady: e => {
            if (e.target !== m.player) return;
            m.ready = true;
            if (!m.want) { e.target.pauseVideo?.(); return; }
            e.target.mute();
            if (m.want !== key) e.target.loadVideoById(m.want); else e.target.playVideo();
          },
          onStateChange: e => {
            if (e.target !== m.player) return;
            const S = window.YT.PlayerState;
            if (e.data === S.PLAYING) {
              if (!m.want) { e.target.pauseVideo?.(); return; }
              const id = e.target.getVideoData?.()?.video_id;
              if (id && id !== m.want) return;         // the last card's, still talking
              m.started = true;
              setPhase('playing');
            } else if (e.data === S.PAUSED && m.want && m.started) {
              // Nobody can pause it here, so this is the browser's doing.
              setPhase('paused');
              if (document.hidden) return;             // picked up again on return
              if (m.rescues++ >= 3) { setStalled(true); return; }
              later(quiet, 120);
            } else if (e.data === S.ENDED && m.want) {
              setPhase('loading');
              e.target.seekTo?.(0); e.target.playVideo();
            }
          },
          onError: e => {
            if (e.target !== m.player || !m.want) return;
            // The same video can be refused once and play a second later.
            if (m.refused < 2) {
              m.refused++;
              const again = m.want;
              later(() => { if (m.want === again) build(again); }, 500 * m.refused);
            } else setPhase('failed');
          },
        },
      });
    }).catch(() => { if (m.want) setPhase('failed'); });
  }, [m, later, quiet]);

  // The card changed.
  useEffect(() => {
    calm();
    setStalled(false); setBlocked(false);
    Object.assign(m, { want: videoKey, started: false, refused: 0, rescues: 0 });
    if (!videoKey) {
      setPhase('idle');
      try { if (m.ready) m.player.pauseVideo(); } catch { /* gone */ }
      return;
    }
    setPhase('loading');
    try { if (m.ready) m.player.pauseVideo(); } catch { /* gone */ }
    // A moment, so flicking past five cards does not load five videos.
    later(() => {
      if (!m.player) { build(videoKey); return; }
      if (!m.ready) return;                            // onReady picks up m.want
      m.loud = wantSound.current && !soundNeedsTap;
      try {
        if (!m.loud) m.player.mute();
        m.player.loadVideoById(videoKey);
      } catch { build(videoKey); return; }
      // Some browsers refuse to start at all rather than start and pause.
      if (m.loud) later(() => { if (!m.started && m.loud) quiet(); }, 2500);
    }, 160);
    // By card and not only by video: two shows can share a trailer.
  }, [card, videoKey, m, build, calm, later, quiet]);

  useEffect(() => {
    // Coming back to the app: the phone stopped it, so start it again.
    const back = () => {
      if (document.hidden || !m.want || !m.ready) return;
      m.rescues = 0;
      try { if (m.player.getPlayerState?.() !== window.YT.PlayerState.PLAYING) { m.player.mute(); m.loud = false; m.player.playVideo(); if (wantSound.current) setBlocked(true); } } catch { /* gone */ }
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      calm();
      m.want = null;
      try { m.player?.destroy?.(); } catch { /* gone */ }
      m.player = null; m.ready = false;
    };
  }, [m, calm]);

  useEffect(() => {
    setShown(false);
    if (phase !== 'playing') return;
    const t = setTimeout(() => setShown(true), CHROME_MS);
    return () => clearTimeout(t);
  }, [phase, videoKey]);

  /**
   * Low Power Mode, Low Data Mode and one accessibility setting all refuse
   * autoplay without telling the page. So if nothing has started in a few
   * seconds there is a Play button, whose tap every one of them honours.
   */
  useEffect(() => {
    if (!videoKey || phase === 'playing') { setStalled(false); return; }
    if (phase === 'failed') { setStalled(true); return; }
    const t = setTimeout(() => setStalled(true), 5000);
    return () => clearTimeout(t);
  }, [videoKey, phase]);

  /** The sound is on screen as the truth: read back, never assumed. */
  const checkSound = useCallback(() => later(() => {
    try { if (m.player?.isMuted?.() && wantSound.current) { m.loud = false; setBlocked(true); } } catch { /* gone */ }
  }, 500), [m, later]);

  useEffect(() => {
    if (phase !== 'playing' || !m.ready) return;
    try {
      if (muted) { m.player.mute(); m.loud = false; setBlocked(false); }
      else if (m.loud) checkSound();
      else if (soundNeedsTap) setBlocked(true);
      else { m.loud = true; m.player.unMute(); m.player.setVolume?.(100); checkSound(); }
    } catch { /* gone */ }
  }, [muted, phase, videoKey, m, checkSound]);

  /** Runs inside the tap itself, which is the only place iOS accepts it. */
  const tapSound = () => {
    if (muted || blocked) {
      m.loud = true; m.rescues = 0;
      setBlocked(false);
      wantSound.current = true;
      try { m.player.unMute(); m.player.setVolume?.(100); m.player.playVideo(); } catch { /* gone */ }
      checkSound();
      if (muted) onToggleMute?.();
    } else onToggleMute?.();
  };

  const startByHand = () => {
    setStalled(false);
    m.rescues = 0;
    if (m.ready && phase !== 'failed') {
      try { m.player.mute(); m.loud = false; m.player.playVideo(); return; } catch { /* rebuild */ }
    }
    m.refused = 0; m.want = videoKey;
    setPhase('loading');
    build(videoKey);
  };

  const on = shown && phase === 'playing';
  return (
    <>
      <div ref={box} aria-hidden="true"
           className={`trailer-frame pointer-events-none absolute inset-0 transition-opacity
                       ${on ? 'opacity-100 duration-700' : 'opacity-0 duration-0'}`} />

      {videoKey && stalled && phase !== 'playing' && (
        <button type="button" onClick={startByHand} aria-label="Play the trailer"
                className="pointer-events-auto absolute inset-x-0 top-1/2 z-30 mx-auto flex w-max
                           -translate-y-1/2 flex-col items-center gap-2">
          <span className="grid h-[4.5rem] w-[4.5rem] place-items-center rounded-full
                           glass border border-white/25 text-white active:scale-90 transition">
            <Play size={30} fill="currentColor" />
          </span>
          <span className="rounded-full glass px-2.5 py-1 text-[11px] text-haze-200">
            {phase === 'failed' ? 'Trailer would not load. Tap to retry.' : 'Tap to play'}
          </span>
        </button>
      )}

      {videoKey && (phase === 'playing' || phase === 'paused') && (
        <button type="button" onClick={tapSound}
          className="tap pointer-events-auto absolute bottom-2 right-2 z-30 rounded-full glass border
                     border-white/15 text-white/90 active:scale-95 transition"
          aria-label={muted ? 'Turn the sound on'
                    : blocked ? 'Sound is blocked until you tap. Tap for sound.'
                    : 'Mute the trailer'}>
          {muted || blocked ? <VolumeX size={19} /> : <Volume2 size={19} />}
          {blocked && !muted && <span className="ml-1 text-[10px] font-medium">tap for sound</span>}
        </button>
      )}
    </>
  );
}
