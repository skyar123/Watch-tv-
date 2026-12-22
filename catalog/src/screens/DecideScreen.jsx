import { useEffect, useMemo, useState } from 'react';
import {
  Sparkles, ArrowLeft, Eye, ThumbsDown, ExternalLink, Check, Heart, AlertTriangle,
  Loader2, Play, ChevronRight, Info,
} from 'lucide-react';
import {
  FEELS, TIMES, SIZES, shortlist, boardsFor, blend, nextPair, choose, neither, drop, dropWhere,
  dislikeTonight, settled, stillIn, verdict,
} from '../lib/decide.js';
import { moodOf } from '../lib/brain.js';
import { learnTags, ratingsOf, tagScore, headsUp } from '../lib/tags.js';
import { subscribedIds, homeOf, openIn, checkEverywhere } from '../lib/services.js';
import { estimateHours } from '../lib/rank.js';
import { pickOf } from '../lib/picks.js';
import { ratingOf, saySample } from '../lib/votes.js';
import { isFinished, nextUnwatched } from '../lib/derive.js';
import { fetchShow } from '../lib/tvmaze.js';
import { useStore, actions, watchedSet, minds } from '../lib/store.js';
import { VideoBox, useTrailer, Reviews } from '../components/Videos.jsx';
import MoodShelf from '../components/MoodShelf.jsx';

/**
 * Tonight: from "what do you want to watch" to one answer in under a minute.
 *
 * Three steps. Say roughly what kind of night it is (or do not), choose between
 * two posters a few times, get one show with the reason, the catch and a way to
 * start it. The thinking is in lib/decide.js; this file is only the asking.
 */

/** Turned down this session. Being offered it again an hour later is nagging. */
const passed = new Set();

const year = s => s.premiered?.slice(0, 4);
const list = names => names.length < 2 ? names.join('')
  : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const hoursText = show => {
  const h = estimateHours(show);
  if (!h) return null;
  const n = h.hours < 10 ? Math.max(1, Math.round(h.hours)) : Math.round(h.hours / 5) * 5;
  return `about ${n} hour${n === 1 ? '' : 's'} in all`;
};

export default function DecideScreen(props) {
  const { ranked, taste, languages, household, pendingLessons, onRerank, onTeach, onRate, onOpen } = props;
  const state = useStore();
  const [feels, setFeels] = useState([]);
  const [time, setTime] = useState(null);
  const [size, setSize] = useState(null);
  const [onlyMine, setOnlyMine] = useState(true);
  /** null while setting up, else { boards, history, relaxed, done } */
  const [game, setGame] = useState(null);

  const mineIds = useMemo(() => subscribedIds(state.services), [state.services]);
  const people = useMemo(
    () => (state.isTogether ? (state.others || []).map(p => ({ id: p.id, name: p.name })) : null),
    [state.isTogether, state.others]);

  // Nothing is under your thumb here, so what you taught it can land at once.
  useEffect(() => { if (pendingLessons > 0) onRerank(); /* on arrival only */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Someone else picked up the phone: this board was not about them.
  useEffect(() => { setGame(null); }, [state.profileId]);
  useEffect(() => { window.scrollTo?.(0, 0); }, [Boolean(game), game?.done]);

  const start = () => {
    const { entries, relaxed } = shortlist(ranked, {
      feels, time, size, onlyMine: onlyMine && mineIds.size > 0, mineIds, languages,
      watched: state.watched, skip: new Set([...passed, ...Object.keys(state.notForMe)]),
    });
    const boards = boardsFor(entries, people?.map(p => p.id));
    setGame({ boards, relaxed, count: entries.length, turn: 0, done: entries.length < 3, history: [] });
  };

  /** Apply one answer to the board of whoever gave it. */
  const answer = fn => setGame(g => {
    const boards = g.boards.map((b, i) => (i === g.turn ? fn(b) : b));
    const all = blend(boards);
    const turn = (g.turn + 1) % boards.length;
    // Both people get the same number of questions before it is called.
    return { ...g, boards, turn, done: turn === 0 && settled(all),
             history: [...g.history, { boards: g.boards, turn: g.turn }] };
  });
  const back = () => setGame(g => {
    if (!g.history.length) return null;
    const last = g.history.at(-1);
    return { ...g, ...last, done: false, history: g.history.slice(0, -1) };
  });
  /** A veto counts on every board. */
  const veto = (show, fn) => {
    passed.add(show.key);
    setGame(g => ({ ...g, boards: g.boards.map(fn) }));
  };

  const ready = ranked?.length > 0;

  return (
    <div className="px-safe">
      {!game && (
        <Setup {...{ state, people, feels, setFeels, time, setTime, size, setSize, onlyMine,
                     setOnlyMine, mineIds, ready, start, household, taste, onTeach, onRate, onOpen }}
               ranked={ranked} pool={props.pool} onSettings={props.onSettings} />
      )}
      {game && !game.done && (
        <Duel game={game} people={people} onBack={back} onOpen={onOpen}
              onPick={(pair, w) => answer(b => choose(b, pair, w))}
              onNeither={pair => answer(b => neither(b, pair))}
              onSeen={show => {
                actions.declareFinished(show);
                veto(show, b => drop(b, show.key));
              }}
              onEnough={() => setGame(g => ({ ...g, done: true }))} />
      )}
      {game?.done && (
        <Answer game={game} people={people} mineIds={mineIds} onOpen={onOpen}
                onVeto={veto} onRestart={() => setGame(null)} onBack={back} />
      )}
    </div>
  );
}

/* ───────────────────────────────────────────────────────────── setup ─── */

function Chip({ on, onClick, children }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={`tap gap-1.5 rounded-full border px-3.5 text-[14px] transition active:scale-95
        ${on ? 'border-white bg-white font-semibold text-ink-950'
             : 'border-white/15 bg-white/[.04] text-haze-200'}`}>
      {children}
    </button>
  );
}

function Setup({ state, people, feels, setFeels, time, setTime, size, setSize, onlyMine, setOnlyMine,
                 mineIds, ready, start, household, taste, onTeach, onRate, onOpen, ranked, pool, onSettings }) {
  const toggleFeel = id => setFeels(f =>
    f.includes(id) ? f.filter(x => x !== id) : [...f, id].slice(-2));
  const one = (v, set) => id => set(v === id ? null : id);
  const called = (state.isTogether ? [] : state.guesses || []).slice(-50);
  const thin = people ? !household?.enough : (taste?.sampleSize ?? 0) < 5;

  return (
    <>
      <header className="pb-3">
        <h1 className="text-[28px] font-bold leading-tight tracking-tight">What are we watching?</h1>
        <p className="mt-1 text-[14px] leading-snug text-haze-300">
          {people ? `Take turns choosing, and get one show that suits ${list(people.map(p => p.name))}.`
                  : 'Choose between two shows a few times and get one answer. Everything here is optional.'}
        </p>
      </header>

      <HowWasIt state={state} onOpen={onOpen} />

      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-haze-200">
          In the mood for <span className="font-normal text-haze-400">(up to two)</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {FEELS.map(f => (
            <Chip key={f.id} on={feels.includes(f.id)} onClick={() => toggleFeel(f.id)}>
              <span aria-hidden="true">{f.emoji}</span>{f.label}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="mb-2 text-[13px] font-semibold text-haze-200">How long have you got</legend>
        <div className="flex flex-wrap gap-2">
          {TIMES.map(t => (
            <Chip key={t.id} on={time === t.id} onClick={() => one(time, setTime)(t.id)}>{t.label}</Chip>
          ))}
          {SIZES.map(s => (
            <Chip key={s.id} on={size === s.id} onClick={() => one(size, setSize)(s.id)}>{s.label}</Chip>
          ))}
        </div>
      </fieldset>

      {mineIds.size > 0 && (
        <div className="mt-2 flex items-center justify-between gap-3">
          <label className="flex items-center gap-2.5" style={{ minHeight: 44 }}>
            <input type="checkbox" checked={onlyMine} onChange={e => setOnlyMine(e.target.checked)}
                   className="h-5 w-5 shrink-0 accent-mint" />
            <span className="text-[14px] text-haze-200">Only on my services</span>
          </label>
          <button type="button" onClick={onSettings} className="tap text-[12.5px] text-haze-400 underline
                                                               decoration-white/20 underline-offset-4">
            Change services
          </button>
        </div>
      )}

      <button type="button" onClick={start} disabled={!ready}
              className="mt-1.5 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-pop
                         text-[17px] font-bold text-ink-950 transition active:scale-[.98]
                         disabled:opacity-60">
        {ready ? <><Sparkles size={19} />Find my show</>
               : <><Loader2 size={18} className="animate-spin" />Loading shows</>}
      </button>

      {ready && (
        <button type="button" onClick={onRate}
                className="mt-3 flex w-full items-center gap-3 rounded-2xl border border-white/12 bg-white/[.05]
                           p-3.5 text-left active:bg-white/10">
          <span className="text-[24px]" aria-hidden="true">🎯</span>
          <span className="min-w-0 flex-1 text-[13.5px] leading-snug">
            <span className="block text-[15px] font-semibold">Does it know you yet?</span>
            <span className="block text-haze-300">
              {called.length >= 5
                ? `It has called ${called.filter(x => x.hit).length} of your last ${called.length} ratings. Ten more makes it sharper.`
                : 'Rate ten shows while it tries to guess your answers.'}
            </span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-haze-400" />
        </button>
      )}

      {thin && ready && (
        <button type="button" onClick={onTeach}
                className="mt-3 flex w-full items-center gap-3 rounded-2xl border border-mint/30 bg-mint/[.07]
                           p-3.5 text-left active:bg-mint/[.12]">
          <Heart size={20} className="shrink-0 text-mint" />
          <span className="min-w-0 flex-1 text-[13.5px] leading-snug">
            <span className="font-semibold">Tell it five shows you love</span>
            <span className="block text-haze-300">
              {people ? 'It needs a few from each of you.' : 'Until then it is mostly guessing from what is popular.'}
            </span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-haze-400" />
        </button>
      )}

      {household && (household.agreed.length > 0 || household.contested.length > 0) && (
        <div className="mt-4 rounded-2xl border border-white/10 bg-white/[.03] p-3 text-[13px] leading-snug">
          {household.agreed.length > 0 && (
            <p><span className="text-mint">You both go for</span> {household.agreed.join(', ')}.</p>
          )}
          {household.contested.length > 0 && (
            <p className="mt-1"><span className="text-gold">You disagree about</span>{' '}
              {household.contested.join(', ')}, so those score lower here.</p>
          )}
        </div>
      )}

      <KeepGoing state={state} pool={pool} onOpen={onOpen} />

      <section className="mt-9">
        <h2 className="mb-2.5 text-[17px] font-bold">Or browse by mood</h2>
        <MoodShelf pool={pool} ranked={ranked} taste={taste} onOpen={onOpen} />
      </section>
    </>
  );
}

/** Last night's answer, and what it was really like. The best lesson there is. */
function HowWasIt({ state, onOpen }) {
  const t = state.tonight;
  if (!t) return null;
  const show = { key: t.key, name: t.name, poster: t.poster, tvmazeId: Number(t.key.split(':')[1]) };
  const early = Date.now() - t.at < 3 * 3600e3;
  const end = fn => () => { fn?.(); actions.clearTonight(); };
  const btn = 'tap rounded-full border border-white/15 bg-white/[.06] px-3.5 text-[13px] active:scale-95';
  return (
    <section className="mb-5 flex gap-3 rounded-2xl border border-white/12 bg-white/[.05] p-3">
      {t.poster && <img src={t.poster} alt="" className="h-24 w-16 shrink-0 rounded-lg object-cover no-drag" />}
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold leading-snug">
          {early ? `Tonight: ${t.name}` : `How was ${t.name}?`}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {early ? <>
            <button type="button" className={btn} onClick={() => onOpen(show)}>Details</button>
            <button type="button" className={btn} onClick={end()}>Changed my mind</button>
          </> : <>
            <button type="button" className={btn} onClick={end(() => actions.rate(state.profileId, show, 'loved'))}>Loved it</button>
            <button type="button" className={btn} onClick={end(() => actions.rate(state.profileId, show, 'fine'))}>Fine</button>
            <button type="button" className={btn} onClick={end(() => actions.rate(state.profileId, show, 'meh'))}>Meh</button>
            <button type="button" className={btn} onClick={end()}>Did not watch</button>
          </>}
        </div>
      </div>
    </section>
  );
}

/** Half-finished shows. Often the answer was already on the sofa with you. */
function KeepGoing({ state, pool, onOpen }) {
  const rows = useMemo(() => {
    const started = Object.entries(state.watched || {})
      .filter(([k, eps]) => !eps.__all && Object.keys(eps).length && !state.notForMe[k])
      .map(([k, eps]) => [k, Math.max(...Object.values(eps))])
      .sort((a, b) => b[1] - a[1]).slice(0, 6);
    if (!started.length) return [];
    const by = new Map(pool.map(s => [s.key, s]));
    return started.map(([k]) => by.get(k)).filter(Boolean);
  }, [state.watched, state.notForMe, pool]);
  const [full, setFull] = useState({});
  useEffect(() => {
    let dead = false;
    for (const s of rows) {
      if (full[s.key]) continue;
      fetchShow(s.tvmazeId).then(r => { if (!dead) setFull(m => ({ ...m, [s.key]: r.show })); }).catch(() => {});
    }
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  const shown = rows.filter(s => !full[s.key] || !isFinished(full[s.key], state.watched[s.key]));
  if (!shown.length) return null;
  return (
    <section className="mt-8">
      <h2 className="mb-2.5 text-[17px] font-bold">Pick up where you left off</h2>
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
        {shown.map(s => {
          const next = full[s.key]?.episodes && nextUnwatched(full[s.key], watchedSet(state, s.key));
          return (
            <button key={s.key} type="button" onClick={() => onOpen(full[s.key] || s)}
                    className="w-[104px] shrink-0 text-left active:opacity-80">
              <img src={s.poster} alt="" className="aspect-[2/3] w-full rounded-xl object-cover no-drag" />
              <span className="mt-1.5 block truncate text-[13px] font-medium">{s.name}</span>
              {next && <span className="block text-[11.5px] text-haze-400">
                Season {next.season}, episode {next.number}</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────── duel ─── */

/** The first sentence of the synopsis, fetched when the card appears. */
function useLogline(show) {
  const [line, setLine] = useState('');
  useEffect(() => {
    let dead = false;
    setLine('');
    fetchShow(show.tvmazeId).then(({ show: full }) => {
      if (dead) return;
      const first = (full.summary || '').match(/^.{25,}?[.!?](?=\s|$)/s)?.[0] || full.summary || '';
      setLine(first);
    }).catch(() => {});
    return () => { dead = true; };
  }, [show.key]);
  return line;
}

function Side({ show, onPick, onSeen, onOpen }) {
  const line = useLogline(show);
  const r = ratingOf(show);
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <button type="button" onClick={onPick} aria-label={`I would rather watch ${show.name}`}
              className="animate-rise text-left transition active:scale-[.97]">
        <img src={show.poster} alt=""
             className="aspect-[2/3] max-h-[36vh] w-full rounded-2xl object-cover no-drag
                        ring-1 ring-white/10" />
        <span className="mt-2 line-clamp-2 text-[16px] font-bold leading-tight">{show.name}</span>
        <span className="mt-1 block text-[12px] text-haze-400">
          {[year(show), show.averageRuntime && `${show.averageRuntime} min`, r && `★ ${r.value.toFixed(1)}`]
            .filter(Boolean).join(' · ')}
        </span>
        <span className="mt-1 line-clamp-3 min-h-[52px] text-[12.5px] leading-snug text-haze-200">{line}</span>
      </button>
      <div className="mt-1 flex justify-between">
        <button type="button" onClick={onSeen} className="tap gap-1 text-[12.5px] text-haze-300">
          <Eye size={15} />Seen it
        </button>
        <button type="button" onClick={onOpen} className="tap text-haze-400"
                aria-label={`More about ${show.name}`}><Info size={17} /></button>
      </div>
    </div>
  );
}

function Duel({ game, people, onBack, onPick, onNeither, onSeen, onEnough, onOpen }) {
  const board = game.boards[game.turn];
  const all = useMemo(() => blend(game.boards), [game.boards]);
  // Anything the other person ruled out is out of this question too.
  const pair = useMemo(() => nextPair({ ...board, out: all.out }), [board, all]);
  const left = stillIn(all);
  const who = people?.[game.turn]?.name;
  useEffect(() => { if (!pair) onEnough(); }, [pair]);
  if (!pair) return null;
  return (
    <section aria-live="polite">
      <div className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="tap -ml-2 text-haze-300" aria-label="Go back">
          <ArrowLeft size={20} />
        </button>
        <p className="text-[12.5px] text-haze-400">
          <span className="font-semibold text-white">{left}</span> of {game.count} still in it
        </p>
        <button type="button" onClick={onEnough} className="tap text-[12.5px] text-haze-300">Just tell me</button>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-pop transition-all duration-500"
             style={{ width: `${Math.max(6, 100 * (1 - (left - 1) / Math.max(1, game.count - 1)))}%` }} />
      </div>
      <h1 className="pb-2 pt-2.5 text-[21px] font-bold leading-tight">
        {who ? `${who}, which one tonight?` : 'Which one tonight?'}
      </h1>
      <div key={`${pair.a.key}|${pair.b.key}`} className="flex gap-3">
        <Side show={pair.a} onPick={() => onPick(pair, 'a')} onSeen={() => onSeen(pair.a)}
              onOpen={() => onOpen(pair.a)} />
        <Side show={pair.b} onPick={() => onPick(pair, 'b')} onSeen={() => onSeen(pair.b)}
              onOpen={() => onOpen(pair.b)} />
      </div>
      <button type="button" onClick={() => onNeither(pair)}
              className="tap mt-2 w-full gap-2 rounded-2xl border border-white/15 bg-white/[.04]
                         text-[14px] font-medium text-haze-200 active:bg-white/10">
        Neither of these
      </button>
    </section>
  );
}

/* ──────────────────────────────────────────────────────────── answer ─── */

function Answer({ game, people, mineIds, onOpen, onVeto, onRestart, onBack }) {
  const state = useStore();
  const models = useMemo(() => minds()
    .map(p => ({ model: learnTags(ratingsOf(p), p.taste?.tags) })).filter(m => m.model.mass >= 5), [state, people]);
  const v = useMemo(() => verdict(blend(game.boards)), [game.boards]);
  const [asking, setAsking] = useState(false);
  const [seen, setSeen] = useState(false);
  const show = v?.winner?.show;
  const trailer = useTrailer(show);
  const [full, setFull] = useState(null);
  useEffect(() => {
    let dead = false;
    setFull(null); setAsking(false); setSeen(false);
    if (show) fetchShow(show.tvmazeId).then(r => { if (!dead) setFull(r.show); }).catch(() => {});
    return () => { dead = true; };
  }, [show?.key]);

  if (!show) {
    return (
      <div className="py-16 text-center">
        <p className="text-[18px] font-bold">Nothing fits all of that</p>
        <p className="mx-auto mt-2 max-w-xs text-[14px] leading-snug text-haze-300">
          Try one mood, any length, or look beyond your services.
        </p>
        <button type="button" onClick={onRestart}
                className="tap mt-5 rounded-full bg-white px-6 text-[15px] font-semibold text-ink-950">
          Change what I asked for
        </button>
      </div>
    );
  }

  const home = homeOf(show, mineIds);
  const link = openIn(show, home);
  const r = ratingOf(show);
  const hours = estimateHours(show);
  const decided = state.tonight?.key === show.key;
  const fit = models?.map(m => tagScore(show, m.model)).filter(Boolean);
  const notes = headsUp(show);
  const catches = [...new Set([
    ...(show._warnings || []),
    ...(hours?.hours >= 60 ? [`It is a long one, ${hoursText(show)}.`] : []),
  ])];
  const relaxed = [
    game.relaxed.includes('services') && 'shows outside your services',
    game.relaxed.includes('size') && 'other lengths',
    game.relaxed.includes('mood') && 'looser matches to the mood',
  ].filter(Boolean);

  const dark = moodOf(show, 'dark');
  const no = fn => () => onVeto(show, fn);
  const why = 'tap rounded-full border border-white/15 bg-white/[.05] px-3.5 text-[13px] active:scale-95';

  return (
    <section className="pb-4">
      <div className="flex items-center justify-between">
        <button type="button" onClick={onBack} className="tap -ml-2 text-haze-300" aria-label="Go back">
          <ArrowLeft size={20} />
        </button>
        <button type="button" onClick={onRestart} className="tap text-[13px] text-haze-300">Start over</button>
      </div>

      {relaxed.length > 0 && (
        <p className="mb-3 text-[12.5px] leading-snug text-gold">
          Too little matched exactly, so this includes {list(relaxed)}.
        </p>
      )}

      <div className="-mx-4 overflow-hidden sm:mx-0 sm:rounded-2xl">
        {trailer ? (
          <VideoBox id={trailer.key} title={trailer.title || `${show.name} trailer`}
                    poster={full?.backdrop} label="Play the trailer" />
        ) : (
          <div className="aspect-video bg-ink-800">
            <img src={full?.backdrop || show.poster} alt="" className="h-full w-full object-cover no-drag" />
          </div>
        )}
      </div>

      <p className="mt-4 text-[13px] font-semibold text-pop-soft">
        {people ? `For ${list(people.map(p => p.name))}, tonight` : 'Tonight, watch'}
      </p>
      <h1 className="mt-0.5 text-[32px] font-extrabold leading-[1.05] tracking-tight">{show.name}</h1>
      <p className="mt-1.5 text-[13px] text-haze-300">
        {[year(show), show.averageRuntime && `${show.averageRuntime} min episodes`, hoursText(show)]
          .filter(Boolean).join(' · ')}
      </p>

      {pickOf(show) && <p className="mt-3 text-[17px] font-medium leading-snug">{pickOf(show).pitch}</p>}
      {full?.summary && (
        <p className="mt-3 line-clamp-5 text-[14.5px] leading-relaxed text-haze-200">{full.summary}</p>
      )}

      {fit?.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {fit[0].why.filter(x => Math.abs(x.w) > 0.1).map(x => (
            <span key={x.tag} className={`rounded-full border px-3 py-1.5 text-[13px]
              ${x.w > 0 ? 'border-mint/35 bg-mint/10 text-mint' : 'border-pop/35 bg-pop/10 text-pop-soft'}`}>
              {x.w > 0 ? '+' : '−'} {x.label}
            </span>
          ))}
          <span className="rounded-full border border-white/15 px-3 py-1.5 text-[13px] text-haze-200">
            Taste score {Math.min(...fit.map(f => f.score))}{!fit[0].sure && ', roughly'}
          </span>
        </div>
      )}

      <div className="mt-4 space-y-2 text-[14px] leading-snug">
        {show._why && <Line icon={<Heart size={16} />} tone="text-mint">{sentence(show._why)}</Line>}
        {v.like.length > 0 && (
          <Line icon={<Sparkles size={16} />} tone="text-mint">
            Tonight you leaned towards {list(v.like.map(s => s.name))}, and this is in that direction.
          </Line>
        )}
        {r?.votes && !/IMDb/.test(show._why || '') && (
          <Line icon={<Check size={16} />} tone="text-mint">
            {r.value.toFixed(1)} on IMDb, from {saySample(r.votes)}.
          </Line>
        )}
        {notes && <Line icon={<Info size={16} />} tone="text-gold">Heads up: {notes}.</Line>}
        {catches.map(c => <Line key={c} icon={<AlertTriangle size={16} />} tone="text-gold">{sentence(c)}</Line>)}
      </div>

      <div className="mt-5 space-y-2">
        {decided ? (
          <p className="flex min-h-[56px] items-center justify-center gap-2 rounded-2xl border border-mint/40
                        bg-mint/10 text-[16px] font-semibold text-mint">
            <Check size={19} />Decided. Enjoy it.
          </p>
        ) : (
          <button type="button" onClick={() => actions.decideOn(show)}
                  className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-pop
                             text-[17px] font-bold text-ink-950 active:scale-[.98]">
            Watch this tonight
          </button>
        )}
        {!decided && (seen ? (
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="How was it?">
            {[['loved', 'Loved'], ['fine', 'Fine'], ['meh', 'Meh']].map(([v, label]) => (
              <button key={v} type="button" onClick={() => {
                actions.rate(state.profileId, show, v, { undoable: true }); onVeto(show, b => drop(b, show.key));
              }} className="min-h-[50px] rounded-2xl bg-white/[.12] text-[15px] font-semibold active:scale-95">{label}</button>
            ))}
          </div>
        ) : (
          <button type="button" onClick={() => setSeen(true)}
                  className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl border
                             border-white/20 text-[15px] font-semibold active:bg-white/10">
            <Eye size={17} />{people ? 'We have seen it' : 'I have seen it'}
          </button>
        ))}
        <div className="flex gap-2">
          {link && (
            <a href={link} target="_blank" rel="noreferrer"
               className="tap flex-1 gap-1.5 rounded-2xl border border-white/20 bg-white/[.07] text-[14px] font-semibold">
              <Play size={15} fill="currentColor" />Open {home.name}
            </a>
          )}
          <a href={checkEverywhere(show)} target="_blank" rel="noreferrer"
             className="tap flex-1 gap-1.5 rounded-2xl border border-white/15 text-[14px] text-haze-200">
            Where to watch<ExternalLink size={13} />
          </a>
        </div>
        <p className="text-[12px] leading-snug text-haze-400">
          {home ? `${home.usually ? 'Usually' : 'At home'} on ${home.name}. Shows do move, so check if it is not there.`
                : 'This app does not know where this one streams, so check before you settle in.'}
        </p>
      </div>

      {!decided && (!asking ? (
        <button type="button" onClick={() => setAsking(true)}
                className="tap mt-2 w-full gap-2 text-[14px] text-haze-300">
          <ThumbsDown size={15} />Not this one
        </button>
      ) : (
        <div className="mt-4 rounded-2xl border border-white/12 bg-white/[.04] p-3">
          <p className="mb-2 text-[14px] font-semibold">What is wrong with it?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={why} onClick={no(b => dislikeTonight(b, show.key))}>Not feeling it</button>
            {hours && <button type="button" className={why} onClick={no(b => dropWhere(drop(b, show.key),
              s => (estimateHours(s)?.hours ?? 0) >= hours.hours * 0.8))}>Too long</button>}
            {dark != null && dark > 0.35 && <button type="button" className={why}
              onClick={no(b => dropWhere(drop(b, show.key),
                s => (moodOf(s, 'dark') ?? 0) >= Math.min(dark, 0.7)))}>Too dark</button>}
            {year(show) && <button type="button" className={why} onClick={no(b => dropWhere(drop(b, show.key),
              s => Number(year(s)) <= Number(year(show)) + 2))}>Too old</button>}
            <button type="button" className={why} onClick={no(b => drop(b, show.key))}>Cannot find it</button>
          </div>
        </div>
      ))}

      <section className="mt-7">
        <h2 className="mb-2 text-[17px] font-bold">What people say</h2>
        <Reviews show={show} />
      </section>

      <section className="mt-6">
        <h2 className="mb-2 text-[17px] font-bold">If not that</h2>
        <div className="grid grid-cols-2 gap-3">
          {[[v.runnerUp, 'Close second'], [v.wildcard, 'Something different']].map(([e, label]) => e && (
            <button key={label} type="button" onClick={() => onOpen(e.show)}
                    className="min-w-0 text-left active:opacity-80">
              <img src={e.show.poster} alt="" className="aspect-[2/3] w-full rounded-2xl object-cover no-drag" />
              <span className="mt-1.5 block text-[12px] text-haze-400">{label}</span>
              <span className="block truncate text-[15px] font-semibold">{e.show.name}</span>
            </button>
          ))}
        </div>
      </section>
    </section>
  );
}

const sentence = s => {
  const t = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

function Line({ icon, tone, children }) {
  return (
    <p className="flex items-start gap-2.5">
      <span className={`mt-px shrink-0 ${tone}`}>{icon}</span><span>{children}</span>
    </p>
  );
}
