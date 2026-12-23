import { useEffect, useMemo, useRef, useState } from 'react';
import { Settings, AlertTriangle, TrendingUp, PlayCircle, Sparkles, X } from 'lucide-react';
import { useStore, actions, watchedSet } from '../lib/store.js';
import { fetchShow } from '../lib/tvmaze.js';
import { nextUnwatched, nextEpisode } from '../lib/derive.js';
import { recommend, inProgress, finishedShows } from '../lib/recommend.js';
import { Unknown, Reason } from '../components/bits.jsx';
import { ago } from '../lib/api.js';
import { shelve } from '../lib/shelves.js';
import { tagsOf, LABEL } from '../lib/tags.js';
import { pickOf } from '../lib/picks.js';
import { homeOf, subscribedIds } from '../lib/services.js';
import { estimateHours } from '../lib/rank.js';

/**
 * Your list: what you are in the middle of, what you saved, what changed
 * service, and what to try next with the reason named.
 */
export default function MineScreen({ pool, onOpen, changes, taste, onSettings, onTeach }) {
  const state = useStore();
  const [full, setFull] = useState({});      // showKey -> show with episodes
  const [recs, setRecs] = useState(null);

  // These memos are load-bearing. Recomputing savedKeys on every render makes
  // trackedKeys new every render, which makes `shows` new, which re-runs the
  // effects below, which set state and render again — an infinite loop that
  // pegs the phone. Keep every link in this chain keyed on a stable value.
  const savedKeys = useMemo(() => Object.keys(state.saved), [state.saved]);
  const trackedKeys = useMemo(
    () => [...new Set([...savedKeys, ...Object.keys(state.watched)])],
    [savedKeys, state.watched],
  );

  // A ref, not state: recording what we have already asked for must not itself
  // trigger a render, or we are back in the same loop.
  const requested = useRef(new Set());

  useEffect(() => {
    let dead = false;
    // Four at a time, saved ones first. One by one, fifty rated shows went ahead
    // of the row you were looking at.
    const queue = trackedKeys.filter(k => !requested.current.has(k));
    const worker = async () => {
      for (let key = queue.shift(); key && !dead; key = queue.shift()) {
        if (requested.current.has(key)) continue;
        requested.current.add(key);
        const id = Number(key.split(':')[1]);
        if (!Number.isFinite(id)) continue;
        try {
          const { show } = await fetchShow(id);
          setFull(p => ({ ...p, [key]: show }));
        } catch {
          // Offline: let the row degrade to a name, and allow a later retry.
          requested.current.delete(key);
        }
      }
    };
    for (let i = 0; i < 4; i++) worker();
    return () => { dead = true; };
  }, [trackedKeys]);

  const shows = useMemo(
    () => trackedKeys.map(k => full[k]).filter(Boolean),
    [trackedKeys, full],
  );

  useEffect(() => {
    let dead = false;
    recommend({ shows, state, pool, limit: 8 })
      .then(r => { if (!dead) setRecs(r); })
      .catch(() => { if (!dead) setRecs([]); });
    return () => { dead = true; };
    // `state` is deliberately not a dependency: the store hands back a new
    // object on every write, and recommendations do not need to be recomputed
    // because a checkbox moved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shows, pool]);

  const watching = inProgress(shows, state);
  const finished = finishedShows(shows, state);
  // From the catalogue already in memory, so the list is there before the details are.
  const waiting = useMemo(() => {
    const want = new Set(savedKeys.filter(k => !state.watched[k]));
    const known = new Map((pool || []).filter(s => want.has(s.key)).map(s => [s.key, s]));
    return [...want].sort((a, b) => (state.saved[b].addedAt || 0) - (state.saved[a].addedAt || 0))
      .map(k => ({ key: k, tvmazeId: Number(k.split(':')[1]), genres: [], ...state.saved[k],
                   ...known.get(k), ...full[k] }));
  }, [savedKeys, state.saved, state.watched, pool, full]);
  const shelves = useMemo(() => shelve(waiting), [waiting]);
  const mineIds = useMemo(() => subscribedIds(state.services), [state.services]);
  const [shelf, setShelf] = useState(null);
  const open = shelves.some(s => s.id === shelf) ? shelf : null;

  const leaving = changes.filter(c => c.lost.length);

  return (
    <div className="px-safe pt-safe">
      <header className="flex items-start justify-between pb-3 pt-2">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight">Mine</h1>
          <p className="mt-0.5 text-[13px] text-haze-400">
            {savedKeys.length} saved · {watching.length} in progress
          </p>
        </div>
        <button type="button" onClick={onSettings} className="tap rounded-full border border-white/12"
                aria-label="Settings">
          <Settings size={18} />
        </button>
      </header>

      {/* The cold-start fix, offered where it is needed rather than buried in
          Settings: with nothing to go on the feed is just "what is popular". */}
      {(taste?.sampleSize ?? 0) < 8 && (
        <button
          type="button"
          onClick={onTeach}
          className="mb-5 flex w-full items-center gap-3 rounded-2xl border border-mint/30
                     bg-mint/[.08] p-3 text-left transition active:scale-[.99]"
        >
          <Sparkles size={18} className="shrink-0 text-mint" />
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-white">
              Tell it what you already like
            </span>
            <span className="block text-[12px] leading-snug text-haze-300">
              {taste?.sampleSize
                ? `${taste.sampleSize} signal${taste.sampleSize > 1 ? 's' : ''} so far, a few more and it stops guessing.`
                : 'It knows nothing about you yet, so the feed is just what is popular.'}
              {' '}You can fill in the other profile too.
            </span>
          </span>
        </button>
      )}

      {/* Leaving soon — a real diff, with the date it changed */}
      {leaving.length > 0 && (
        <section className="mb-5 rounded-2xl border border-gold/25 bg-gold/[.07] p-3">
          <h2 className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold uppercase
                         tracking-wider text-gold">
            <AlertTriangle size={13} />Availability changed
          </h2>
          {leaving.map(c => (
            <div key={c.key} className="mb-2 last:mb-0">
              <p className="text-[13.5px] font-medium">{c.name}</p>
              <p className="text-[12px] text-haze-200">
                Left {c.lost.join(', ')}
                {c.nowOn.length ? `, still on ${c.nowOn.join(', ')}` : ', not on any subscription now'}.
              </p>
              <p className="text-[10px] text-haze-400">Noticed {ago(Date.now() - c.at)}</p>
            </div>
          ))}
        </section>
      )}
      {changes.some(c => c.gained.length) && (
        <section className="mb-5 rounded-2xl border border-mint/25 bg-mint/[.06] p-3">
          <h2 className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold uppercase
                         tracking-wider text-mint">
            <TrendingUp size={13} />Newly available
          </h2>
          {changes.filter(c => c.gained.length).map(c => (
            <p key={c.key} className="text-[13px]">
              <span className="font-medium">{c.name}</span>
              <span className="text-haze-200"> arrived on {c.gained.join(', ')}</span>
            </p>
          ))}
        </section>
      )}

      {watching.length > 0 && (
        <Section title="Carry on" icon={<PlayCircle size={13} />}>
          {watching.map(({ show, done, total, pct }) => {
            const up = nextUnwatched(show, watchedSet(state, show.key));
            const next = nextEpisode(show);
            return (
              <Row key={show.key} show={show} onOpen={onOpen}>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-mint" style={{ width: `${pct * 100}%` }} />
                </div>
                <p className="mt-1 text-[12px] text-haze-200">
                  {up ? <>Next: <span className="text-white">S{up.season}E{up.number} · {up.name}</span></>
                      : 'All aired episodes watched'}
                </p>
                <p className="text-[11px] text-haze-400">
                  {done} of {total}
                  {next && ` · S${next.season}E${next.number} airs ${new Date(next.airsAt)
                    .toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`}
                </p>
              </Row>
            );
          })}
        </Section>
      )}

      {waiting.length > 0 && (
        <section className="mb-6" aria-label="Saved">
          <h2 className="mb-2 text-[19px] font-bold tracking-tight">Saved to watch</h2>
          {shelves.length > 1 && (
            <div className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 pb-1" style={{ scrollbarWidth: 'none' }}
                 role="group" aria-label="Kinds of show">
              <Pill on={!open} onClick={() => setShelf(null)}>All {waiting.length}</Pill>
              {shelves.map(s => (
                <Pill key={s.id} on={open === s.id} onClick={() => setShelf(open === s.id ? null : s.id)}>
                  <span aria-hidden="true">{s.emoji}</span> {s.name} {s.shows.length}
                </Pill>
              ))}
            </div>
          )}
          {shelves.filter(s => !open || s.id === open).map(s => (
            <div key={s.id} className="mb-5">
              <h3 className="text-[15.5px] font-semibold"><span aria-hidden="true">{s.emoji}</span> {s.name}</h3>
              <p className="mb-2 text-[12.5px] text-haze-400">{s.blurb}</p>
              {s.shows.map(show => (
                <SavedRow key={show.key} show={show} home={homeOf(show, mineIds)} onOpen={onOpen}
                          onRemove={() => actions.unsave(show.key)} />
              ))}
            </div>
          ))}
        </section>
      )}

      {finished.length > 0 && (
        <Section title="Finished">
          <p className="mb-2 text-[12px] text-haze-400">
            {finished.map(f => f.show.name).join(', ')}
          </p>
        </Section>
      )}

      <Section title="Because of what you have watched">
        {recs === null && <p className="text-[12.5px] text-haze-400">Working it out…</p>}
        {recs?.length === 0 && (
          <Unknown>
            Nothing to go on yet. Mark some episodes watched and this fills in with
            recommendations that name the show they came from.
          </Unknown>
        )}
        <div className="space-y-2.5">
          {recs?.map((r, i) => (
            <div key={`${r.name}-${i}`}
                 className="rounded-2xl border border-white/10 bg-white/[.03] p-3">
              <div className="flex gap-3">
                {r.poster && (
                  <img src={r.poster} alt="" loading="lazy"
                       className="h-20 w-[54px] shrink-0 rounded-md object-cover no-drag" />
                )}
                <div className="min-w-0">
                  <p className="text-[14.5px] font-semibold">{r.name}</p>
                  <p className="mt-0.5 text-[12.5px] leading-snug text-haze-200">{r.because}</p>
                  <Reason confidence={r.confidence}>{r.caveat}</Reason>
                  <p className="mt-0.5 text-[10px] text-haze-400">Method: {r.engine}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Section>

      {!savedKeys.length && !Object.keys(state.watched).length && (
        <div className="mt-8 rounded-2xl border border-white/10 bg-white/[.03] p-5 text-center">
          <p className="text-[14px] font-medium">Nothing saved yet.</p>
          <p className="mt-1 text-[12.5px] text-haze-400">
            Save something from the feed and this page starts tracking where you are,
            when the next episode airs, and when a show leaves a service.
          </p>
        </div>
      )}
    </div>
  );
}

function Pill({ on, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
            className={`tap shrink-0 whitespace-nowrap rounded-full border px-3 text-[13px] font-medium
              ${on ? 'border-white bg-white text-ink-950' : 'border-white/15 text-haze-200'}`}>
      <span>{children}</span>
    </button>
  );
}

/** Enough to know what you are getting into: what it is, how it feels, how long, where. */
function SavedRow({ show, home, onOpen, onRemove }) {
  const h = estimateHours(show)?.hours;
  const feel = (tagsOf(show)?.tags || []).filter(t => !DULL.has(t)).slice(0, 3).map(t => LABEL[t]).join(', ');
  const said = pickOf(show)?.pitch || (show.summary || '').split(/(?<=[.!?])\s/)[0];
  const facts = [home && `${home.usually ? 'Usually on' : 'On'} ${home.name}`,
    show.averageRuntime && `${show.averageRuntime} min`,
    h && `about ${Math.max(1, Math.round(h))} hour${Math.round(h) > 1 ? 's' : ''} in all`].filter(Boolean).join(' · ');
  return (
    <div className="mb-2 flex rounded-2xl border border-white/10 bg-white/[.03]">
      <button type="button" onClick={() => onOpen(show)}
              className="flex min-w-0 flex-1 gap-3 p-2.5 text-left active:opacity-70">
        {show.poster && <img src={show.poster} alt="" loading="lazy"
             className="h-[96px] w-[64px] shrink-0 rounded-lg object-cover no-drag" />}
        <span className="min-w-0 flex-1">
          <span className="block text-[15.5px] font-semibold leading-tight">{show.name}</span>
          {facts && <span className="mt-0.5 block text-[12px] text-mint">{facts}</span>}
          {said && <span className="mt-1 line-clamp-3 text-[13px] leading-snug text-haze-200">{said}</span>}
          {feel && <span className="mt-1 block text-[12px] text-haze-400">{feel}</span>}
        </span>
      </button>
      <button type="button" onClick={onRemove} aria-label={`Remove ${show.name} from saved`}
              className="tap shrink-0 self-start text-haze-400"><X size={16} /></button>
    </div>
  );
}
/** True of nearly everything, or already said by the shelf. */
const DULL = new Set(['present_day', 'drama', 'comedy', 'ensemble', 'serialized', 'glossy']);

function Section({ title, icon, children }) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase
                     tracking-wider text-haze-400">{icon}{title}</h2>
      {children}
    </section>
  );
}

function Row({ show, onOpen, children }) {
  return (
    <button type="button" onClick={() => onOpen(show)}
      className="mb-2 flex w-full gap-3 rounded-2xl border border-white/10 bg-white/[.03] p-2.5
                 text-left transition active:scale-[.99] last:mb-0">
      {show.poster && (
        <img src={show.poster} alt="" loading="lazy"
             className="h-[86px] w-[58px] shrink-0 rounded-lg object-cover no-drag" />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14.5px] font-semibold">{show.name}</p>
        {children}
      </div>
    </button>
  );
}
