import { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from 'react';
import { RefreshCw, Loader2, Sparkles, LayoutGrid, Rows3 } from 'lucide-react';
import FeedCard from '../components/FeedCard.jsx';
import GridView from '../components/GridView.jsx';
import { useStore, actions, minds } from '../lib/store.js';
import { forYou } from '../lib/foryou.js';
import { remember, recall } from '../lib/deck.js';
import TrailerLayer from '../components/TrailerLayer.jsx';
import { ratingsOf } from '../lib/tags.js';
import ProfileBar from '../components/ProfileBar.jsx';
import { isFinished } from '../lib/derive.js';
import { availability } from '../lib/providers.js';
import { fetchShow } from '../lib/tvmaze.js';
import { recordSwipe } from '../lib/session.js';
import { featuresOf } from '../lib/taste.js';
import { Freshness } from '../components/bits.jsx';
import { bucketOf, bucketName, countByService, subscribedIds, serviceById, homeOf, MINE, ALL }
  from '../lib/services.js';
import { buzzing, femaleLed, queer, COLLECTIONS } from '../lib/collections.js';
import { buildShowMatcher } from '../lib/newsmatch.js';
import { castLoaded } from '../lib/cast.js';
import { resolveId, fetchTrailer, fetchProviders, fetchShowExtra, backdropUrl } from '../lib/tmdb.js';
import { getEnding } from '../data/curated.js';
import { cliffhangerRisk } from '../lib/derive.js';

/**
 * The feed.
 *
 * Two rules do most of the work here:
 *
 *  1. Exactly one card is "active" at a time, computed from the scroll offset.
 *     Only the active card gets a trailer, and leaving a card destroys its
 *     player — a phone will happily let you build a stack of twenty decoding
 *     video elements and then die.
 *
 *  2. Enrichment (TMDB trailer + providers) is lazy and only for cards near the
 *     one you are looking at. Enriching the whole list on load would be dozens
 *     of function calls for shows you will never scroll to.
 */
const NONE = [];

export default function FeedScreen({ shows, meta, loading, onOpen, onRefresh,
                                    pendingLessons = 0, onRerank, onRate: onRound, rankedFor = '', paused = false }) {
  const containerRef = useRef(null);
  const gridRef = useRef(null);
  /**
   * Switching to the feed from a grid tile has to scroll to that show, and the
   * feed container does not exist while the grid is up. So the index is parked
   * here and an effect consumes it on the render after the mode flips.
   */
  const jumpTo = useRef(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [cardH, setCardH] = useState(0);
  const [muted, setMuted] = useState(true);
  const [enrichment, setEnrichment] = useState({});   // showKey -> { trailerKey, providers, ... }
  const claimed = useRef(new Set());                  // shows already being fetched
  const state = useStore();
  const isGrid = state.feedView === 'grid';
  /** The short list, in the feed and in the grid alike. A filter opens up the rest. */
  const curated = !state.serviceFilter && !state.collectionFilter;

  /**
   * Every service in the catalogue, biggest first, counted from the real rows.
   * Derived from the unfiltered list so the counts do not shrink as you filter,
   * which would make the chips lie about how much is there.
   */
  // Counting 82,000 shows for the grid's chips takes long enough to feel, so
  // the tiles go up first and the numbers follow.
  const [counting, setCounting] = useState(false);
  useEffect(() => {
    if (!isGrid) { setCounting(false); return; }
    const t = setTimeout(() => setCounting(true), 700);
    return () => clearTimeout(t);
  }, [isGrid]);
  const whole = state.collectionFilter || (isGrid && counting) ? shows : NONE;
  const serviceCounts = useMemo(
    () => countByService(whole, { mine: state.services }),
    [whole, state.services],
  );

  /** The service ids behind this profile's subscription list. */
  const mineIds = useMemo(() => subscribedIds(state.services), [state.services]);

  /**
   * Press coverage, for the Getting buzz collection.
   *
   * Fetched once and only when a collection is first opened, because it is a
   * request to thirteen outlets and the feed does not need it to work. The
   * matcher is the same one the News screen uses, so a show is in Getting buzz
   * because a named publication wrote about it, with the headline attached.
   */
  const [articles, setArticles] = useState(null);
  const wantNews = state.collectionFilter === 'buzz';
  useEffect(() => {
    if (!wantNews || articles || !shows.length) return;
    let dead = false;
    (async () => {
      try {
        const res = await fetch('/api/news?limit=90');
        const doc = await res.json();
        const match = buildShowMatcher(shows, []);
        if (!dead) setArticles((doc.items || []).map(a => ({ ...a, shows: match(a) })));
      } catch { if (!dead) setArticles([]); }
    })();
    return () => { dead = true; };
  }, [wantNews, articles, shows]);

  /**
   * The collections, computed from the whole catalogue rather than the filtered
   * list, so the counts on the chips do not shrink while you use them.
   *
   * Each entry keeps its reason, which the tiles render. A row of shows with no
   * stated reason is a streaming service's "Trending Now": a claim nobody can
   * check.
   */
  const collected = useMemo(() => {
    const out = {};
    out.queer = queer(whole);
    out.female = castLoaded() ? femaleLed(whole) : [];
    out.buzz = articles ? buzzing(whole, articles) : [];
    return out;
  }, [whole, articles]);

  const collectionCounts = useMemo(() => ({
    buzz: collected.buzz.length,
    female: collected.female.length,
    queer: collected.queer.length,
  }), [collected]);

  /** show key -> the sentence explaining why it is in the open collection. */
  const reasons = useMemo(() => {
    const list = collected[state.collectionFilter];
    if (!list) return null;
    return new Map(list.map(e => [e.show.key, e.why]));
  }, [collected, state.collectionFilter]);

  /**
   * The short list, dealt like a hand of cards.
   *
   * Every rating re-ranks what is to come. What you are looking at, and the one
   * under it, stay put: a feed that swaps the card under your thumb is the
   * worst thing it can do.
   */
  const who = `${state.profileId}|${(state.services || []).join()}`;
  const [person, shuffle] = rankedFor.split('|');
  const ours = person === state.profileId;
  const [deck, setDeck] = useState({ who: null, shuffle: null, n: 0, shows: [] });
  const live = ours && deck.who === who && deck.shuffle === shuffle;
  /** What was next last time, to be going on with. See lib/deck.js. */
  const early = useMemo(() => recall(who), [who]);
  const at = useRef({ who: null, i: 0, list: [] });
  useEffect(() => {
    if (!curated || !shows.length || !ours) return;
    const byKey = new Map(shows.map(s => [s.key, s]));
    const people = state.isTogether ? [...(state.others || []), state] : [state];
    const loves = people.flatMap(p => Object.entries(p.saved || {}).filter(([, s]) => s.loved))
      .map(([k]) => byKey.get(k)).filter(Boolean);
    const next = forYou(shows, { mineIds, loves });
    setDeck(d => {
      const others = d.who === who && d.shuffle !== shuffle;      // you asked for new ones
      const keep = others || at.current.who !== who ? []
        : at.current.list.slice(0, isGrid ? undefined : at.current.i + 2);
      const held = new Set(keep.map(s => s.key));
      return { who, shuffle, n: d.n + (others ? 1 : 0),
               shows: [...keep, ...next.filter(s => !held.has(s.key))] };
    });
  }, [shows, curated, who, ours, shuffle]);

  /** Saved a moment ago: it says so, then goes. */
  const [leaving, setLeaving] = useState(null);

  const visible = useMemo(() => {
    // Gone from here once it is hidden, finished or on your saved list.
    const stays = s => !state.notForMe[s.key] && !isFinished(s, state.watched[s.key])
      && (!state.saved[s.key] || s.key === leaving);
    if (curated) {
      const list = live ? deck.shows
        : at.current.who === who && at.current.list.length ? at.current.list : early;
      return list.filter(stays);
    }
    // A collection replaces the ranking order with its own, because "what the
    // press is writing about" is itself an ordering and re-sorting it by taste
    // would bury the thing that made it a collection.
    const base = state.collectionFilter && collected[state.collectionFilter]?.length
      ? collected[state.collectionFilter].map(e => e.show)
      : shows;
    /**
     * Two ways a show leaves the feed, and they mean opposite things.
     *
     * `notForMe` is a no: it teaches the model to avoid this kind of thing.
     * Finished is a yes that is done with: it teaches the model to find MORE
     * like it (a finish is the second strongest signal there is, worth 3
     * against 1.6 for a save) while never showing you this one again.
     *
     * Both are applied here rather than left to the ranker so the card goes
     * the moment you tap, instead of at the next re-rank. Tapping "Seen it"
     * and watching the show sit there is how you end up tapping it twice.
     */
    const kept = base.filter(stays);
    if (!state.serviceFilter || state.serviceFilter === ALL) return kept;
    if (state.serviceFilter === MINE) return kept.filter(s => mineIds.has(bucketOf(s)));
    return kept.filter(s => bucketOf(s) === state.serviceFilter);
  }, [shows, state.notForMe, state.watched, state.saved, leaving, state.serviceFilter,
      state.collectionFilter, collected, mineIds, curated, deck, live, who, early]);
  if (curated) at.current = { who, i: activeIdx, list: visible };
  useEffect(() => {
    if (curated && live) remember(who, visible.slice(activeIdx, activeIdx + 14));
  }, [curated, live, who, visible, activeIdx]);

  // Counted over everything, so the chip does not shrink while you use it.
  /** Nothing to go on yet, so the most useful button is the one that fixes that. */
  const untaught = useMemo(() => minds().every(p => ratingsOf(p).size < 5), [state]);

  const mineCount = useMemo(
    () => whole.reduce((n, s) => n + (mineIds.has(bucketOf(s)) ? 1 : 0), 0),
    [whole, mineIds],
  );

  /**
   * Turning a service on or off writes the profile's subscription list, which
   * is stored by the names providers.js uses, because that is what the TMDB
   * availability lookup speaks when a key exists. So the id is translated back
   * on the way out rather than a second list being kept in step by hand.
   */
  const toggleService = useCallback(id => {
    const def = serviceById(id);
    if (!def) return;
    const label = def.provider || def.name;
    const current = state.services || [];
    const has = subscribedIds(current).has(id);
    actions.setServices(has
      ? current.filter(n => !subscribedIds([n]).has(id))
      : [...current, label]);
  }, [state.services]);

  // Switching profile changes the whole order, so start from the top rather
  // than leaving you halfway down someone else's feed.
  //
  // The same applies when the catalogue's second tier lands and the ranking is
  // rebuilt: the scroll position is preserved by the browser but now points at
  // a completely different show. Keying on the first show's identity catches
  // both cases and ignores harmless re-renders.
  /**
   * Move the feed to a row.
   *
   * Never scroll a windowed snap container directly: only rendered cards carry
   * a snap point, so a scroll into the spacer region is dragged back to the
   * nearest real card. This sets the window and leaves the scrolling to the
   * effect below, which runs once the target row exists.
   */
  // Counted, because asking for the row you are already on changes nothing else:
  // the request used to sit there and go off on your first scroll, dragging you
  // back to the top.
  const [jumps, setJumps] = useState(0);
  const goToRow = useCallback(i => { jumpTo.current = i; setActiveIdx(i); setJumps(n => n + 1); }, []);

  // The short list holds still by itself; only the long ones can shift underneath.
  const topKey = curated ? `${who}|${deck.n}` : visible[0]?.key;
  useEffect(() => { goToRow(0); }, [state.profileId, topKey, goToRow]);

  /**
   * Which card is centred.
   *
   * This was an IntersectionObserver, and it desynchronised: the observer is
   * set up once per list length, so when the catalogue's second tier landed and
   * the ranking was rebuilt, it went on watching nodes whose data-idx had moved
   * underneath it. The feed sat on index 296 of 457 while scrollTop was 0,
   * showing a blank placeholder.
   *
   * Scroll-snap makes an observer unnecessary. The container always comes to
   * rest on an exact multiple of the card height, so the index is arithmetic —
   * it cannot drift, it needs no bookkeeping, and it does not care how many
   * rows there are.
   */
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;                     // grid mode: there is no feed to read
    let frame = 0;
    const read = () => {
      frame = 0;
      const h = root.clientHeight || 1;
      // The same number drives the index arithmetic and the spacer heights, so
      // the windowed list and the scroll position cannot disagree about where
      // a card starts.
      setCardH(prev => (prev === h ? prev : h));
      const i = Math.round(root.scrollTop / h);
      setActiveIdx(prev => (prev === i ? prev : Math.max(0, Math.min(i, visible.length - 1))));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    root.addEventListener('scroll', onScroll, { passive: true });
    read();
    return () => {
      root.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
    // isGrid is a dependency because the container this listens to is
    // unmounted while the grid is up. Without it the cleanup detached the
    // listener on the way into the grid and nothing re-attached it on the way
    // back, so the feed scrolled with a frozen index and the wrong card kept
    // its trailer.
  }, [visible.length, isGrid]);

  // When a card leaves or an undo puts one back, the browser tries to follow the
  // card it was resting on, which lands you one off. The place is what holds.
  useLayoutEffect(() => {
    const root = containerRef.current;
    if (!root || !cardH || jumpTo.current != null) return;
    const y = Math.min(activeIdx, visible.length - 1) * cardH;
    if (Math.abs(root.scrollTop - y) > cardH / 2) root.scrollTop = y;
    // Only when the list itself changes: this must never fight a scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Mark as seen so Tonight can avoid re-suggesting what you just scrolled past.
  //
  // Only in the feed. A tile going past in the grid is not the same as having
  // looked at a show, and counting it would let one fast scroll mark forty
  // shows as seen and then penalise every one of them.
  useEffect(() => {
    if (isGrid) return;
    const show = visible[activeIdx];
    if (show) actions.markSeen(show.key);
  }, [activeIdx, visible, isGrid]);

  /**
   * Land on the show whose tile was tapped.
   *
   * The feed container is mounted by this render, so the scroll has to wait
   * for it; a layout effect would still be a frame early on the first mount.
   */
  useEffect(() => {
    if (isGrid || jumpTo.current == null) return;
    const root = containerRef.current;
    if (!root) return;
    const i = jumpTo.current;

    // Two passes, and the order matters. Only rendered cards carry
    // `scroll-snap-align`, and the feed snaps on `mandatory`, so scrolling into
    // the spacer region lands on nothing and the browser drags the scroll back
    // to the nearest real card: a jump to row 20,000 arrived at row 3, and
    // switching profile left the scroll at row 2,800 with the window at the
    // top. So move the window first, let it render, and scroll on the next pass
    // when the target has a snap point to land on.
    if (activeIdx !== i) { setActiveIdx(i); return; }
    jumpTo.current = null;
    root.scrollTo({ top: i * root.clientHeight, behavior: 'instant' });
  }, [isGrid, activeIdx, jumps, visible.length > 0]);

  // Enrich the active card and the next two. Nothing further ahead.
  //
  // The guard is a ref, not the enrichment state. Writing a placeholder into
  // state to mark a show as claimed would change a dependency of this effect,
  // re-run it, and the cleanup would cancel the very fetch that placeholder was
  // protecting — so nothing ever finished and every card read
  // "looking for a trailer" forever.
  useEffect(() => {
    // Nothing here is cancelled when you scroll on. It used to be, and a card
    // whose lookup was cut off was never asked about again: it said "Finding a
    // trailer" for ever.
    const cancelled = false;
    // The grid shows posters, which are already in the baked row. Enriching
    // from it would fire trailer and provider lookups for shows nobody has
    // opened, which is the opposite of why the grid exists.
    if (isGrid) return;
    const want = [activeIdx, activeIdx + 1, activeIdx + 2]
      .map(i => visible[i]).filter(s => s && !claimed.current.has(s.key));
    if (!want.length) return;

    want.forEach(async show => {
        claimed.current.add(show.key);

        const curated = getEnding(show.tvmazeId);
        const base = {};

        // Start the trailer FIRST and do not await it yet. It is the thing the
        // feed is for, it depends on nothing else, and behind the episode and
        // TMDB lookups it took long enough that the first card stayed a still
        // image for several seconds. /api/trailer falls back to a scored
        // YouTube search, so this works with no TMDB key at all.
        const trailerP = fetchTrailer({
          name: show.name, premiered: show.premiered, key: show.key,
        });

        // Show it the moment it lands, rather than waiting for the rest of the
        // enrichment to finish.
        trailerP.then(t => {
          if (cancelled) return;
          setEnrichment(p => ({ ...p, [show.key]: {
            ...(p[show.key] || {}),
            // trailerDone separates "still looking" from "looked and found
            // nothing". Without it a card whose lookup failed sat on
            // "Finding a trailer…" for ever, which is a lie about a finished
            // request.
            trailerDone: true,
            trailerKey: t.key || null,
            trailerReason: t.key ? null : (t.reason || 'no_trailer_found'),
            trailerSource: t.source, trailerConfidence: t.confidence,
            trailerTitle: t.title, trailerChannel: t.channel,
          } }));
        }).catch(() => {
          if (cancelled) return;
          setEnrichment(p => ({ ...p, [show.key]: {
            ...(p[show.key] || {}), trailerDone: true, trailerReason: 'trailer_unreachable',
          } }));
        });

        // The /shows index carries no episodes, so the headline number this app
        // exists for — total hours — is missing until we ask for them. Lazily,
        // for the card in view and the next two only.
        let full = null;
        try {
          ({ show: full } = await fetchShow(show.tvmazeId));
        } catch { /* the card still renders from the index record */ }
        if (cancelled) return;
        base.full = full;
        // Cliffhanger risk reads episode ratings, so it can only be worked out
        // once the episodes are here.
        base.ending = cliffhangerRisk(full || show, curated);

        const match = await resolveId(show);
        if (cancelled) return;
        if (!match || match.unavailable) {
          const reason = match?.unavailable || 'no_tmdb_match';
          const t = await trailerP;
          if (cancelled) return;
          setEnrichment(p => ({ ...p, [show.key]: {
            ...(p[show.key] || {}),
            ...base,
            trailerKey: t.key,
            trailerReason: t.key ? null : (t.reason || reason),
            trailerSource: t.source,
            trailerConfidence: t.confidence,
            trailerTitle: t.title,
            trailerChannel: t.channel,
            // Carry the reason into providers too, so the card can say WHY
            // availability is unknown rather than just that it is.
            providers: { available: false, reason },
          } }));
          return;
        }

        const [trailer, providers, extra] = await Promise.all([
          trailerP, fetchProviders(match.id), fetchShowExtra(match.id),
        ]);
        if (cancelled) return;

        // Record the provider set so "leaving soon" has something to diff.
        if (providers.available) {
          actions.logProviders(show.key, providers.flatrate.map(p => p.name).sort());
        }

        setEnrichment(p => ({
          ...p,
          [show.key]: {
            ...(p[show.key] || {}),
            ...base,
            tmdbId: match.id,
            matchConfidence: match.confidence,
            trailerKey: trailer.key,
            trailerReason: trailer.key ? null : trailer.reason,
            trailerSource: trailer.source,
            trailerConfidence: trailer.confidence,
            trailerTitle: trailer.title,
            trailerChannel: trailer.channel,
            providers,
            extra,
            backdrop: extra.available ? extra.backdrop : backdropUrl(match.backdrop_path),
          },
        }));
    });
  }, [activeIdx, visible, isGrid]);

  const overlay = useRef(null);
  const onDrag = useCallback(style => { if (overlay.current) Object.assign(overlay.current.style, style); }, []);

  const handleOpen = useCallback(show => onOpen(show, enrichment[show.key]), [onOpen, enrichment]);
  const handleSave = useCallback((show, opts) => {
    if (opts?.viaSwipe || opts?.viaDoubleTap) recordSwipe(featuresOf(show), true);
    if (!opts?.viaSwipe) {
      setLeaving(show.key);
      setTimeout(() => setLeaving(k => (k === show.key ? null : k)), 750);
    }
    actions.save(show, opts);
  }, []);

  /**
   * "I watched it" and "I loved it", from the card.
   *
   * These are the two strongest things a person can tell a recommender, and
   * until now the only way to say either was the seeding screen. In the taste
   * model a finish is worth 3 and being loved is worth 4, against 1.6 for a
   * save, so one tap here moves the feed further than a dozen swipes.
   *
   * Both toggle. Marking a show watched by accident and being unable to take it
   * back would poison the profile permanently, and the profile is the product.
   */
  const handleWatched = useCallback(show => {
    const isWatched = Boolean(state.watched[show.key]);
    actions.declareFinished(show, { on: !isWatched });
    if (!isWatched) recordSwipe(featuresOf(show), true);
  }, [state.watched]);

  const handleRate = useCallback((show, v) => {
    actions.rate(state.profileId, show, v, { undoable: true });
    recordSwipe(featuresOf(show), v !== 'meh');
  }, [state.profileId]);

  /** The live provider list when there is one, else where it usually lives. */
  const homeFor = (show, e) => {
    const a = availability(e?.providers, state.services);
    if (a?.known) return a.onMine.length ? { name: a.onMine[0].canon, usually: false } : null;
    return homeOf(show, mineIds);
  };
  const handleHide = useCallback(show => {
    recordSwipe(featuresOf(show), false);
    actions.notForMe(show);
  }, []);

  if (!visible.length && (loading || !shows.length || (curated && !live))) {
    return (
      <div className="grid h-screen-d place-items-center">
        <div className="flex flex-col items-center gap-3 text-haze-400">
          <Loader2 className="animate-spin" size={26} />
          <p className="text-sm">{state.isTogether ? 'Picking for the two of you' : 'Picking for you'}</p>
        </div>
      </div>
    );
  }

  if (!visible.length) {
    return (
      <div className="grid h-screen-d place-items-center px-8 text-center">
        <div>
          <p className="text-lg font-medium">Nothing left in the feed.</p>
          <p className="mt-2 text-sm text-haze-400">
            You have hidden everything here. Unhide shows in Settings.
          </p>
        </div>
      </div>
    );
  }

  /**
   * The rendered window. Three cards either side is what the old placeholder
   * rule already kept alive, so nothing about how much decodes has changed.
   * Before the first measurement there is no spacer arithmetic to do, and the
   * feed is at the top anyway, so it renders the first few rows flat.
   */
  const WINDOW = 3;
  const firstRow = cardH ? Math.max(0, activeIdx - WINDOW) : 0;
  const lastRow = Math.min(visible.length - 1, (cardH ? activeIdx : 0) + WINDOW);

  return (
    <div className="relative">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-start
                      justify-between px-safe pt-safe">
        <div className="pointer-events-auto flex items-center gap-2">
          <ProfileBar collapsed />
          <span className="max-w-[9.5rem] text-[12px] leading-tight text-haze-300">
            {/* "12 / 457" is a position, and the grid has no single position.
                Showing one anyway would be a number that means nothing. */}
            {isGrid ? `${visible.length.toLocaleString()} shows${curated ? (state.isTogether ? ' for you both' : ' for you') : ''}`
              : curated ? `${live ? `${activeIdx + 1} of ${visible.length} ` : ''}${state.isTogether ? 'for you both' : 'for you'}`
              : `${(activeIdx + 1).toLocaleString()} / ${visible.length.toLocaleString()}`}
            {state.collectionFilter && (
              <span className="text-mint"> · {
                COLLECTIONS.find(c => c.id === state.collectionFilter)?.name
              }</span>
            )}
            {state.serviceFilter
              ? <span className="text-mint"> · {bucketName(state.serviceFilter)}</span>
              : !curated && meta?.total > visible.length && (
                  <span className="text-haze-400"> of {meta.total.toLocaleString()}</span>
                )}
            {!curated && meta?.loaded === 'core' && <span className="text-gold"> · loading more</span>}
          </span>
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => { jumpTo.current = activeIdx; actions.setFeedView(isGrid ? 'feed' : 'grid'); }}
            className="tap rounded-full glass border border-white/15 text-white"
            aria-label={isGrid ? 'Switch to the full-screen feed' : 'Switch to the grid'}
            aria-pressed={isGrid}
          >
            {isGrid ? <Rows3 size={17} /> : <LayoutGrid size={17} />}
          </button>
          {/* Offered rather than done to you: the feed holds still while you
              swipe, and you decide when to let it re-read what it learned. */}
          {curated && !isGrid && live && untaught && (
            <button type="button" onClick={onRound}
                    className="tap rounded-full bg-mint px-3.5 text-[13px] font-semibold text-ink-950 active:scale-95">
              Teach it
            </button>
          )}
          {!curated && pendingLessons >= 4 && (
            <button
              type="button"
              onClick={onRerank}
              className="tap gap-1.5 rounded-full glass border border-mint/40 px-3
                         text-[12px] font-medium text-mint active:scale-95"
            >
              <Sparkles size={13} />Re-rank
              <span className="text-mint/70">{pendingLessons}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => { onRefresh(); }}
            className="tap rounded-full glass border border-white/15 text-white"
            aria-label="Show me others"
          >
            <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {isGrid ? (
        <GridView
          shows={visible}
          saved={state.saved}
          scrollRef={gridRef}
          onOpenShow={(show, i) => { jumpTo.current = i; actions.setFeedView('feed'); }}
          services={serviceCounts}
          activeService={state.serviceFilter}
          onService={id => actions.setServiceFilter(id)}
          subscribed={mineIds}
          onToggleService={toggleService}
          mineCount={mineCount}
          collections={collectionCounts}
          activeCollection={state.collectionFilter}
          onCollection={id => actions.setCollectionFilter(id)}
          reasons={reasons}
          onSave={handleSave}
          onHide={handleHide}
        />
      ) : (
      <div ref={containerRef} className="feed-scroll relative h-screen-d overflow-y-scroll">
        {/* One player for the whole feed, laid over the card that is up and
            scrolling with it. Building one per card meant a second or more of
            loading each time, and a phone forgets the sound was allowed. */}
        {cardH > 0 && (
          <div className="pointer-events-none absolute inset-x-0 z-20 overflow-hidden"
               style={{ top: activeIdx * cardH, height: cardH }}>
            <div ref={overlay} className="feed-body absolute inset-0">
              <div className="feed-media relative overflow-hidden">
                <TrailerLayer card={visible[activeIdx]?.key} muted={muted} onToggleMute={() => setMuted(m => !m)}
                  videoKey={paused ? null : enrichment[visible[activeIdx]?.key]?.trailerKey || null} />
              </div>
            </div>
          </div>
        )}
        {/*
          Only the cards around you exist. Everything above and below is a
          single spacer of the exact remaining height.

          This used to render one element per show and lean on cheap
          placeholders for the far ones, which was fine at 457 shows and is not
          fine at 32,138: that is 32,138 wrappers for React to reconcile on
          every swipe, before a single pixel is painted. The spacers keep the
          scroll height at exactly `count * cardH`, so the scrollbar, the index
          arithmetic and a jump straight to row 20,000 all still work.

          Windowing is safe here specifically because of `scroll-snap-stop:
          always` in index.css: one gesture can move at most one card, so the
          window can never be outrun by momentum.
        */}
        {firstRow > 0 && <div style={{ height: firstRow * cardH }} aria-hidden="true" />}
        {visible.slice(firstRow, lastRow + 1).map((show, k) => {
          const i = firstRow + k;
          const e = enrichment[show.key];
          const rich = e?.full || show;      // episodes arrive with enrichment
          const isActive = i === activeIdx;
          return (
            <div key={show.key} data-idx={i}>
              <FeedCard
                show={rich}
                why={show._why}
                index={i}
                active={isActive}
                enriched={e}
                home={homeFor(show, e)}
                onDrag={onDrag}
                onOpen={handleOpen}
                onSave={handleSave}
                onHide={handleHide}
                onWatched={handleWatched}
                onRate={handleRate}
                saved={Boolean(state.saved[show.key])}
              />
            </div>
          );
        })}
        {lastRow < visible.length - 1 && (
          <div style={{ height: (visible.length - 1 - lastRow) * cardH }} aria-hidden="true" />
        )}
      </div>
      )}
    </div>
  );
}
