import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import BottomNav from './components/BottomNav.jsx';
import Sheet from './components/Sheet.jsx';
import ShowDetail from './components/ShowDetail.jsx';
import FirstRun from './components/FirstRun.jsx';
import FeedScreen from './screens/FeedScreen.jsx';
import DecideScreen from './screens/DecideScreen.jsx';
import MineScreen from './screens/MineScreen.jsx';
import NewsScreen from './screens/NewsScreen.jsx';
import SearchScreen from './screens/SearchScreen.jsx';
import SettingsScreen from './screens/SettingsScreen.jsx';
import TeachScreen from './screens/TeachScreen.jsx';
import RateScreen from './screens/RateScreen.jsx';
import TasteOffer from './components/TasteOffer.jsx';
import { learnTags, ratingsOf } from './lib/tags.js';
import { tasteFromUrl } from './lib/tasteLink.js';
import { fetchShow } from './lib/tvmaze.js';
import { loadCatalogue, loadDelta, applyDelta } from './lib/catalogue.js';
import { loadVotes } from './lib/votes.js';
import { loadBrain, buildAffinity } from './lib/brain.js';
import { subscribedIds } from './lib/services.js';
import { loadCast } from './lib/cast.js';
import { adoptFromUrl } from './lib/household.js';
import { buildBaseline } from './lib/taste.js';
import { buildKinship } from './lib/kinship.js';
import { loadRepresentation } from './lib/representation.js';
import { rankCatalogue, rankTogetherCatalogue, scoreCandidate, worthScoring, appetiteOf, describeCommonGround, makersOf } from './lib/rank.js';
import { REPRESENTATION, ENDINGS, CONTENT } from './data/curated.js';
import { refresh } from './lib/api.js';
import { isFinished } from './lib/derive.js';
import { useStore, providerChanges, getRaw, view, TOGETHER, minds } from './lib/store.js';
import { buildTaste } from './lib/taste.js';
import { installSync } from './lib/sync.js';
import ProfileBar from './components/ProfileBar.jsx';
import UndoToast from './components/UndoToast.jsx';

/** Everything the ranker needs to know about one person's loves. */
function personal(taste, profile) {
  const loved = taste.signals.filter(s => s.w >= 1);
  return { affinity: buildAffinity(taste.signals), makers: makersOf(loved.map(s => s.show)),
           tagModel: learnTags(ratingsOf(profile), profile.taste?.tags) };
}

/**
 * The shell. Tab state lives here; each screen owns its own data.
 *
 * The feed pool is loaded once and shared, because Tonight and the
 * recommendations both need a candidate pool and refetching it per screen on a
 * phone connection is rude.
 */
export default function App() {
  const [tab, setTab] = useState(() => getRaw().startTab || 'tonight');
  const [pool, setPool] = useState([]);
  const [poolMeta, setPoolMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);      // { show, enriched }
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [teachOpen, setTeachOpen] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);
  const [offer, setOffer] = useState(null);            // a taste carried in the link
  useEffect(() => {
    const look = () => { const t = tasteFromUrl(); if (t) setOffer(t); };
    look();
    window.addEventListener('hashchange', look);
    return () => window.removeEventListener('hashchange', look);
  }, []);
  const [detailShows, setDetailShows] = useState({});   // key -> full show, for taste
  const [reshuffle, setReshuffle] = useState(0);        // manual 'show me others'
  const state = useStore();

  // Sync on load, on returning to the app, and when coming back online.
  useEffect(() => { installSync(); }, []);

  // The representation index backs the queer and disability filters and the
  // rep: taste features, so it has to be in before the first ranking.
  const [repReady, setRepReady] = useState(false);
  useEffect(() => { loadRepresentation().finally(() => setRepReady(true)); }, []);

  // The map of which shows are alike. Ranks without it, re-ranks when it lands.
  const [brain, setBrain] = useState(0);
  const [brainIn, setBrainIn] = useState(false);
  useEffect(() => { loadBrain().then(r => setBrain(r.count)).finally(() => setBrainIn(true)); }, []);

  const [votesIn, setVotesIn] = useState(false);
  /**
   * Rank once, when everything that decides the order is here.
   *
   * It used to rank on the first piece to arrive and again for each one after,
   * so the feed dealt itself five different hands in the first few seconds. The
   * timer is for a phone on a bad signal: something is better than a spinner.
   */
  const [late, setLate] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLate(true), 9000); return () => clearTimeout(t); }, []);
  const settled = late || (brainIn && votesIn && repReady && poolMeta?.loaded === 'all');

  const loadPool = useCallback(async () => {
    setLoading(true);
    try {
      // The catalogue arrives in two pieces: the popular core first so the feed
      // starts, then the rest. The old code fetched /shows?page=0 at runtime —
      // 250 shows out of 94,500 — which is why nothing here could ever feel
      // like a real recommendation.
      /**
       * Real vote counts, alongside the catalogue rather than after it.
       *
       * Every rating here is a TVmaze average with no sample size, so the
       * ranker had to shrink ratings using popularity as a stand-in for how
       * many people voted. IMDb publishes the real number free and keyless;
       * see lib/votes.js. It is 318 kB and not worth blocking the feed for, so
       * it lands when it lands and the next rank picks it up.
       */
      loadVotes().then(r => {
        if (r.ok) setPoolMeta(m => ({ ...m, votes: r.count }));
      }).finally(() => setVotesIn(true));
      // Billed leads, for the Female-led collection. Same deal: a side file
      // that lands when it lands rather than something the feed waits on.
      loadCast().then(r => {
        if (r.ok) setPoolMeta(m => ({ ...m, cast: r.count }));
      });

      const { shows: baked } = await loadCatalogue((shows, meta) => {
        buildBaseline(shows);       // what television looks like, recomputed as the pool grows
        setPool(shows);
        setPoolMeta(m => ({ ...meta, votes: m?.votes, cast: m?.cast }));
        setLoading(false);
      });

      /**
       * Then catch up on whatever changed since the build.
       *
       * The index is baked, so it ages. TVmaze publishes the exact delta for
       * the whole database in one request, a scheduled function collects it
       * nightly, and this folds it in. Last, and never blocking: the feed is
       * already running by the time it lands, and a stale catalogue is a
       * perfectly good catalogue.
       */
      const delta = await loadDelta();
      if (delta?.shows?.length) {
        const { shows: fresh, updated, added } = applyDelta(baked, delta);
        if (updated || added) {
          buildBaseline(fresh);
          setPool(fresh);
          setPoolMeta(m => ({ ...m, delta: { updated, added, at: delta.updatedAt } }));
        }
      }
    } catch (e) {
      setPool([]);
      setPoolMeta({ error: e.message });
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadPool(); }, [loadPool]);

  const hardRefresh = useCallback(async () => {
    await refresh();          // clears the memo AND the service worker API cache
    setReshuffle(n => n + 1); // and rebuild the order, applying seen-fatigue now
    await loadPool();
  }, [loadPool]);

  /**
   * Open the detail sheet. The feed already has episodes embedded, but a show
   * arriving from search or news does not, so fetch the full record on demand.
   */
  const openDetail = useCallback(async (show, enriched) => {
    setDetail({ show, enriched, loading: !show.episodes });
    if (show.episodes) setDetailShows(m => ({ ...m, [show.key]: show }));
    if (!show.episodes) {
      try {
        const { show: full } = await fetchShow(show.tvmazeId);
        setDetailShows(m => ({ ...m, [full.key]: full }));
        setDetail(d => (d?.show.key === show.key ? { ...d, show: full, loading: false } : d));
      } catch {
        setDetail(d => (d?.show.key === show.key ? { ...d, loading: false, error: true } : d));
      }
    }
  }, []);

  /**
   * Everything we know about, keyed, so the taste model can look up the shows
   * behind a save or a finish. The pool plus anything opened in detail.
   */
  const showsByKey = useMemo(() => {
    const m = new Map();
    for (const s of pool) m.set(s.key, s);
    for (const [k, s] of Object.entries(detailShows)) m.set(k, s);
    return m;
  }, [pool, detailShows]);

  /**
   * Shows this person finished, which is what kinship is computed outward from.
   */
  const finishedSeeds = useMemo(() => {
    const out = [];
    for (const [key, eps] of Object.entries(state.watched || {})) {
      const show = showsByKey.get(key);
      if (!show || !isFinished(show, eps)) continue;
      out.push({ show, loved: Boolean(state.saved?.[key]?.loved) });
    }
    // Loved first. "Seen it" used to be skipped entirely here, because it has
    // no episode list, so this only ever ran for people who ticked episodes.
    return out.sort((a, b) => b.loved - a.loved || (b.show.weight ?? 0) - (a.show.weight ?? 0))
      .slice(0, 5).map(x => x.show);
  }, [state.watched, state.saved, showsByKey]);

  const [kinship, setKinship] = useState(new Map());
  const kinshipFor = useRef('');

  useEffect(() => {
    const sig = `${state.profileId}|${finishedSeeds.map(s => s.tvmazeId).join(',')}`;
    if (!finishedSeeds.length || kinshipFor.current === sig) return;
    kinshipFor.current = sig;
    let dead = false;
    buildKinship(finishedSeeds)
      .then(m => { if (!dead) setKinship(m); })
      .catch(() => {});
    return () => { dead = true; };
  }, [finishedSeeds, state.profileId]);

  // Narrow deps, like taste and languages above. Depending on the whole store
  // object meant every "mark seen" produced a new appetite, which re-ran the
  // ranking effect, which replaced every card in the feed — cards were
  // detaching from the DOM mid-tap.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const appetite = useMemo(() => appetiteOf(state, showsByKey), [state.watched, showsByKey]);

  /** The languages this person actually watches in. */
  const englishOnly = state.isTogether ? (state.others || []).some(p => p.taste?.englishOnly)
    : Boolean(state.taste?.englishOnly);
  const languages = useMemo(() => new Set(englishOnly ? ['English'] :
    [...Object.keys(state.watched || {}), ...Object.keys(state.saved || {})]
      .map(k => showsByKey.get(k)?.language).filter(Boolean),
  ), [state.watched, state.saved, showsByKey, englishOnly]);

  const taste = useMemo(
    () => buildTaste(state, showsByKey),
    // Taste is built from saves, finishes and hides. Rebuilding it because a
    // card scrolled past would churn the feed for no gain.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showsByKey, state.profileId, state.saved, state.watched, state.notForMe, state.rated, state.taste],
  );

  /**
   * A signature of everything that should legitimately change the feed order.
   *
   * Notably absent: `seen`. The order applies a fatigue penalty to shows you
   * scrolled past, and that penalty has to be applied ONCE, when the order is
   * built. Recomputing it live means the top card is penalised the instant it
   * appears, drops, is replaced, and the replacement is penalised in turn — a
   * feed that deals itself a new hand under your thumb. It marked 54 shows as
   * seen in a single load before it hit React's update limit.
   */
  const orderKey = useMemo(() => [
    state.profileId,
    state.isTogether ? 'together' : 'solo',
    pool.length, settled,
    Object.keys(state.watched).length, Object.keys(state.rated || {}).length,
    Math.floor(Object.keys(state.notForMe).length / 3),
    JSON.stringify(state.taste?.explicit || {}), englishOnly,
    reshuffle,
    // Which services you pay for decides what you can actually watch.
    (state.services || []).join(','),
  ].join('|'), [state, pool.length, reshuffle, settled, englishOnly]);

  /**
   * Swipes are deliberately NOT in orderKey.
   *
   * Every save and hide teaches the model something, and rebuilding the order
   * on each one reshuffles the deck under your thumb — a hidden card is
   * removed by the visible filter anyway, so the re-rank buys nothing and
   * costs everything. Worse, undoing a hide re-ranked the feed and the show
   * you just rescued did not come back: it had picked up a seen-fatigue
   * penalty and dropped three hundred places.
   *
   * So the order holds while you swipe, and what you taught it lands on the
   * next rebuild — a refresh, a profile switch, or the prompt below once you
   * have taught it enough to be worth re-reading.
   */
  const learnedSince = useMemo(
    () => Object.keys(state.saved).length + Object.keys(state.notForMe).length,
    [state.saved, state.notForMe],
  );
  const [learnedAtBuild, setLearnedAtBuild] = useState(0);
  const pendingLessons = Math.max(0, learnedSince - learnedAtBuild);

  const [ranked, setRanked] = useState([]);
  /** Which person, and which shuffle, the list above was built for. */
  const [rankedFor, setRankedFor] = useState('');

  /**
   * The ranker reads these, but a change to them must not itself rebuild the
   * order — taste is derived from saved and hidden, so listing it as a
   * dependency put every swipe straight back into reshuffling the feed by the
   * back door. Refs keep the values current and the rebuild explicit.
   */
  const split = useRef(null);
  const live = useRef({ taste, kinship, appetite, languages });
  live.current = { taste, kinship, appetite, languages };

  useEffect(() => {
    if (!pool.length || !settled) return;
    const s = getRaw();
    const v = view(s);
    const { kinship: k, languages: langs } = live.current;
    const who = minds(s);
    const shared = {
      seen: v.seen, notForMe: v.notForMe, watched: v.watched,
      hideUnavailable: v.hideUnavailable, languages: langs,
      mineIds: subscribedIds(v.services),
      // Providers are only known for shows the feed has already enriched, so
      // this is a bonus where we have it rather than a filter we pretend to.
      availabilityFor: () => ({ known: false, onMine: [] }),
    };

    // The long tail never changes order, so it is copied once and not per rating.
    const id = `${v.profileId}|${[...langs].join()}`;
    if (split.current?.pool !== pool || split.current.id !== id) {
      const { near, far } = worthScoring(pool, { ...v.watched, ...v.saved }, langs);
      split.current = { pool, id, near, tail: far.map(x => ({ ...x, _score: -999 })) };
    }
    const { near, tail } = split.current;

    // In slices, so rating a card never freezes the one sliding in after it.
    let dead = false;
    const spread = async step => {
      for (let i = 0; i < near.length && !dead; i += 250) {
        step(near.slice(i, i + 250));
        await new Promise(r => setTimeout(r, 0));
      }
      return !dead;
    };
    const land = rows => {
      setRankedFor(`${v.profileId}|${reshuffle}`);
      setRanked(rows.map(r => ({ ...r.show, _why: r.reason, _terms: r.terms, _score: r.total,
        _warnings: r.warnings, _confidence: r.confidence, _explore: r.explore,
        ...(r.per && { _per: Object.fromEntries(r.per.map(x => [x.person.id, x.s.total])) }) })).concat(tail));
    };
    const people = who.map(p => {
      const taste = buildTaste(p, showsByKey);
      return { id: p.id, name: p.name, taste, kinship: k,
               appetite: appetiteOf(p, showsByKey), ...personal(taste, p) };
    });
    (async () => {
      if (v.isTogether) {
        const rows = [];
        if (!await spread(some => rows.push(...rankTogetherCatalogue(some, people, shared)))) return;
        land(rows.sort((x, y) => y.total - x.total));
      } else {
        const ctx = { ...shared, ...people[0] }, scores = new Map();
        if (!await spread(some => some.forEach(x => scores.set(x, scoreCandidate(x, ctx))))) return;
        land(rankCatalogue(near, ctx, { scores }));
      }
    })();
    setLearnedAtBuild(Object.keys(v.saved).length + Object.keys(v.notForMe).length);
    return () => { dead = true; };
    // orderKey is the complete list of things that may reorder the feed.
    // Everything else the ranker needs is read from `live` at build time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderKey, pool]);

  /** Where the two of you agree, and where you do not. Only in Together. */
  const household = useMemo(() => {
    if (!state.isTogether) return null;
    const people = (state.others || []).map(p => ({
      name: p.name, taste: buildTaste(p, showsByKey),
    }));
    return { ...describeCommonGround(people), names: people.map(p => p.name) };
  }, [state.isTogether, state.others, showsByKey]);

  const changes = providerChanges(state);
  const leavingCount = changes.filter(c => c.saved && c.lost.length).length;

  /**
   * Join the household named in the link, once, before anything else reads it.
   *
   * Sharing the app means sharing a URL carrying the household code, so the
   * second phone is in the household the moment it opens rather than after
   * someone reads a code out loud. See lib/household.js.
   */
  useEffect(() => { adoptFromUrl(); }, []);

  // Ask who is holding this phone, exactly once. Until that is answered every
  // phone is Skylar, which is how two people spent a week training one profile.
  if (!state.introSeen) return <FirstRun />;

  return (
    <div className="min-h-screen-d bg-ink-950">
      {tab !== 'feed' && (
        <div className="sticky top-0 z-30 glass px-safe pt-safe">
          <div className="flex items-center justify-between gap-2 py-2">
            <ProfileBar />
          </div>
        </div>
      )}

      <main className={tab === 'feed' ? '' : 'pb-24'}>
        {tab === 'feed' && (
          <FeedScreen
            shows={ranked} rankedFor={rankedFor} paused={Boolean(detail || rateOpen || teachOpen || settingsOpen || offer)} meta={poolMeta} loading={loading}
            onOpen={openDetail} onRefresh={() => setReshuffle(n => n + 1)} onRate={() => setRateOpen(true)}
            pendingLessons={pendingLessons}
            onRerank={() => setReshuffle(n => n + 1)}
          />
        )}
        {tab === 'tonight' && (
          <DecideScreen pool={pool} ranked={ranked} taste={taste} onOpen={openDetail}
                        household={household} languages={languages}
                        pendingLessons={pendingLessons}
                        onRerank={() => setReshuffle(n => n + 1)}
                        onTeach={() => setTeachOpen(true)} onRate={() => setRateOpen(true)}
                        onSettings={() => setSettingsOpen(true)} />
        )}
        {tab === 'mine' && (
          <MineScreen pool={pool} onOpen={openDetail} changes={changes} taste={taste}
                      onSettings={() => setSettingsOpen(true)}
                      onTeach={() => setTeachOpen(true)} />
        )}
        {/* The catalogue is what lets a story name the show it is about, and
            openDetail is what makes that name tappable. */}
        {tab === 'news' && <NewsScreen catalogue={pool} onOpen={openDetail} />}
        {tab === 'search' && <SearchScreen onOpen={openDetail} catalogue={pool} />}
      </main>

      <UndoToast />

      <BottomNav tab={tab} onChange={setTab} badge={{ mine: leavingCount }} />


      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Settings" peek={0.9}>
        <SettingsScreen onClose={() => setSettingsOpen(false)} taste={taste}
                        onTeach={() => { setSettingsOpen(false); setTeachOpen(true); }}
                        onRate={() => { setSettingsOpen(false); setRateOpen(true); }}
                        onTaste={t => { setSettingsOpen(false); setOffer(t); }} catalogue={pool} />
      </Sheet>

      <Sheet open={rateOpen} onClose={() => { setRateOpen(false); setReshuffle(n => n + 1); }}
             title="Does it know you?" peek={0.96}>
        {rateOpen && <RateScreen catalogue={pool} onOpen={openDetail}
                                 onClose={() => { setRateOpen(false); setReshuffle(n => n + 1); }} />}
      </Sheet>

      <Sheet open={Boolean(offer)} onClose={() => setOffer(null)} title="Load your taste" peek={0.8}>
        {offer && <TasteOffer taste={offer} pool={pool}
                              onDone={() => { setOffer(null); setReshuffle(n => n + 1); setTab('tonight'); }} />}
      </Sheet>

      <Sheet open={teachOpen} onClose={() => setTeachOpen(false)} title="Tell it what you like" peek={0.94}>
        <TeachScreen catalogue={pool} onClose={() => { setTeachOpen(false); setReshuffle(n => n + 1); }} />
      </Sheet>

      <Sheet
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.show.name}
      >
        {detail && (
          <ShowDetail
            show={detail.show}
            enriched={detail.enriched}
            loading={detail.loading}
            onClose={() => setDetail(null)}
            /* Following a person's credits opens another show in the same
               sheet. openDetail already handles a partial record by fetching
               the full one, which is exactly the shape a credit gives us. */
            onOpenShow={openDetail}
            catalogue={pool}
          />
        )}
      </Sheet>
    </div>
  );
}
