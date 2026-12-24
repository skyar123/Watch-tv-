import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, AlertCircle, Loader2, Sparkles, Flame, Clock, SlidersHorizontal } from 'lucide-react';
import { ago, getJSON } from '../lib/api.js';
import { useStore, mind, pairMind } from '../lib/store.js';
import { buildShowMatcher } from '../lib/newsmatch.js';
import { homeOf, subscribedIds } from '../lib/services.js';
import { KIND_ORDER, affinityFrom, foldStories, rankForYou, rankLatest, rankTop, voiceName, voiceOf } from '../lib/goss.js';
import { useGoss, gossMemory, opened, more, mute, keep, sawFeed } from '../lib/gossmemory.js';
import GossCard, { KINDS } from '../components/GossCard.jsx';

const PAGE = 24;
const bare = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * News, run the way the Goss runs in the PS5 catalog: bursts of beef,
 * trailers, reviews, podcasts and chatter, ordered by what you open and what
 * you watch, each saying why it is there.
 *
 * The order is worked out once and then holds still. Opening a story, saving
 * one or turning a voice down never moves the card you are looking at; the
 * next visit, chip or refresh uses what was learned.
 */
export default function NewsScreen({ catalogue = [], onOpen }) {
  const state = useStore();
  const mem = useGoss();
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState('all');
  const [order, setOrder] = useState('you');
  const [tuning, setTuning] = useState(false);
  const [playing, setPlaying] = useState(null);
  const [justMuted, setJustMuted] = useState(null);   // { link, voice, name }
  const [count, setCount] = useState(PAGE);
  const [seenAt] = useState(() => gossMemory().seenAt);
  const stop = useCallback(() => setPlaying(null), []);

  const load = useCallback(async (again = false) => {
    setLoading(true);
    try {
      const r = await getJSON('/api/goss', { memo: !again, timeoutMs: 25000 });
      setData(r.data); setError(false); sawFeed();
    } catch { setError(true); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  /** Everything this person, or the pair, has said about shows. */
  const me = useMemo(() => (state.isTogether ? pairMind() : mind(state.profiles?.[state.profileId]) || state), [state]);
  const mine = useMemo(() => {
    if (!catalogue.length) return [];
    const byKey = new Map(catalogue.map(s => [s.key, s]));
    return [...new Set([...Object.keys(me.saved || {}), ...Object.keys(me.watched || {})])].map(k => byKey.get(k)).filter(Boolean);
  }, [me.saved, me.watched, catalogue]);
  const mineKeys = useMemo(() => new Set(mine.map(s => s.key)), [mine]);
  const paid = useMemo(() => subscribedIds(state.services), [state.services]);
  const homeFor = useCallback(show => homeOf(show, paid), [paid]);

  const rows = useMemo(() => {
    const raw = data?.bursts || [];
    if (!catalogue.length) return raw;
    const match = buildShowMatcher(catalogue, mine);
    // A trailer names its show outright, so it is matched on the exact title.
    const named = new Set(raw.filter(b => b.showName).map(b => bare(b.showName)));
    const byName = new Map();
    for (const s of catalogue) {
      const k = bare(s.name);
      if (named.has(k) && String(s.premiered || 0) >= String(byName.get(k)?.premiered || 0)) byName.set(k, s);
    }
    return raw.map(b => {
      const exact = b.showName && byName.get(bare(b.showName));
      return { ...b, shows: exact ? [{ show: exact, how: 'quoted', where: 'title' }] : b.showName ? [] : match(b) };
    });
  }, [data, catalogue, mine]);

  const about = useCallback(b => (b.shows || []).some(h => mineKeys.has(h.show.key)), [mineKeys]);
  /** What you said about the show in it. A no counts as much as a yes. */
  const interestIn = useCallback(b => {
    for (const { show } of b.shows || []) {
      const k = show.key, v = me.rated?.[k]?.v;
      const is = me.notForMe?.[k] ? 'hidden' : v === 'meh' ? 'meh' : v === 'loved' || me.saved?.[k]?.loved ? 'loved'
        : me.saved?.[k] ? 'saved' : v === 'fine' || me.watched?.[k] ? 'fine' : null;
      if (is) return { is, name: show.name };
    }
    return null;
  }, [me]);

  // Queer outlets also cover courts and politics. All of that stays on their
  // own shelf; the rest of this tab is about television.
  const tv = useMemo(() => rows.filter(b => b.tv !== false || about(b)), [rows, about]);
  const pick = useCallback(id => (id === 'all' ? tv : id === 'mine' ? rows.filter(about)
    : id === 'queer' ? rows.filter(b => b.tone === 'queer')
    : id === 'unread' ? tv.filter(b => !gossMemory().read.includes(b.link))
    : tv.filter(b => b.kind === id)), [rows, tv, about]);

  const ready = rows.length > 0;
  const cards = useMemo(() => {
    if (!ready || kind === 'kept') return [];
    const m = gossMemory(), list = pick(kind);
    const sorted = order === 'latest' ? rankLatest(list) : order === 'top' ? rankTop(list)
      : rankForYou(list, { voices: affinityFrom(m.voices), kinds: affinityFrom(m.kinds), muted: new Set(m.muted),
                           read: new Set(m.read), interestIn });
    return foldStories(sorted);
    // Deliberately not on `interestIn`: saving a show from here must not reshuffle the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, data, kind, order, catalogue.length > 0, state.profileId]);

  const shown = kind === 'kept' ? mem.kept : cards;
  // Turned down just now: that card says so where it stood, and only what is
  // below it goes. Anything above would drag the page up under your thumb.
  const mutedAt = justMuted ? shown.findIndex(b => b.link === justMuted.link) : -1;
  const visible = shown.filter((b, i) => mutedAt < 0 || i <= mutedAt || order !== 'you' || voiceOf(b) !== justMuted.voice);

  const choose = fn => { fn(); setCount(PAGE); setPlaying(null); setJustMuted(null); window.scrollTo({ top: 0 }); };
  const more$ = useRef(null);
  useEffect(() => {
    if (!more$.current) return undefined;
    const w = new IntersectionObserver(([e]) => { if (e.isIntersecting) setCount(n => n + PAGE); }, { rootMargin: '1200px' });
    w.observe(more$.current);
    return () => w.disconnect();
  }, [count, visible.length]);

  const readSet = useMemo(() => new Set(mem.read), [mem.read]);
  const keptSet = useMemo(() => new Set(mem.kept.map(k => k.link)), [mem.kept]);
  const isFresh = b => seenAt > 0 && b.at > seenAt;
  const fresh = tv.filter(isFresh).length, unread = tv.filter(b => !readSet.has(b.link)).length;
  const yours = rows.filter(about).length, queer = rows.filter(b => b.tone === 'queer').length;
  const chips = [
    ['all', 'Everything', tv.length], ['mine', 'Your shows', yours],
    ...KIND_ORDER.map(k => [k, KINDS[k].label, tv.filter(b => b.kind === k).length]).filter(c => c[2] > 0),
    ...(queer ? [['queer', 'Queer press', queer]] : []),
    ...(unread < tv.length ? [['unread', 'Unread', unread]] : []),
    ...(mem.kept.length ? [['kept', 'Saved', mem.kept.length]] : []),
  ];
  const down = (data?.sources || []).filter(s => !s.ok);

  return (
    <div className="px-safe pt-safe">
      <header className="flex items-start justify-between pb-3 pt-2">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight">News</h1>
          {fresh > 0 ? (
            <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-pop-soft">
              <span className="h-2 w-2 rounded-full bg-pop" />{fresh} new since you last looked
            </p>
          ) : data?.fetchedAt && <p className="mt-0.5 text-[12.5px] text-haze-400">Checked {ago(Date.now() - data.fetchedAt)}</p>}
        </div>
        <button type="button" onClick={() => choose(() => load(true))}
                className="tap rounded-full border border-white/12" aria-label="Refresh news">
          <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
        </button>
      </header>

      <div className="mb-2 flex gap-1.5">
        {[['you', 'For you', Sparkles], ['top', 'Top', Flame], ['latest', 'Latest', Clock]].map(([id, label, Icon]) => (
          <button key={id} type="button" onClick={() => choose(() => setOrder(id))} aria-pressed={order === id}
                  className={`tap flex-1 gap-1.5 rounded-full border text-[13px] font-bold
                    ${order === id ? 'border-white bg-white text-ink-950' : 'border-white/12 text-haze-300'}`}>
            <Icon size={14} />{label}
          </button>
        ))}
        {order === 'you' && (
          <button type="button" onClick={() => setTuning(!tuning)} aria-expanded={tuning}
                  aria-label="What this feed has learned about you"
                  className={`tap shrink-0 rounded-full border ${tuning ? 'border-white bg-white text-ink-950' : 'border-white/12 text-haze-300'}`}>
            <SlidersHorizontal size={15} />
          </button>
        )}
      </div>
      {tuning && order === 'you' && <Tuning mem={mem} rows={rows} />}

      <div className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 pb-1">
        {chips.map(([id, label, n]) => (
          <button key={id} type="button" onClick={() => choose(() => setKind(id))} aria-pressed={kind === id}
                  className={`tap shrink-0 rounded-full border px-3.5 text-[13px]
                    ${kind === id ? 'border-white/25 bg-white/15 font-semibold text-white' : 'border-white/10 text-haze-300'}`}>
            {label}{n > 0 && <span className={`ml-1.5 ${id === 'mine' ? 'text-mint' : 'opacity-60'}`}>{n}</span>}
          </button>
        ))}
      </div>

      {loading && !data && (
        <p className="flex items-center justify-center gap-2 py-16 text-[14px] text-haze-400">
          <Loader2 size={17} className="animate-spin" />Getting into it...
        </p>
      )}
      {!loading && !ready && (
        <div className="py-14 text-center text-[14px] text-haze-300">
          <p>{error ? 'The news could not be reached.' : 'Nothing to report. Suspiciously quiet.'}</p>
          <button type="button" onClick={() => load(true)} className="tap mt-2 rounded-full bg-white/10 px-5 font-semibold text-white">Try again</button>
        </div>
      )}
      {ready && kind === 'mine' && yours === 0 && (
        <p className="rounded-2xl border border-white/10 bg-white/[.03] p-4 text-[13.5px] leading-relaxed text-haze-300">
          {mine.length === 0 ? 'Nothing to match against yet. Save or rate a few shows and stories about them will collect here.'
            : `Nobody has written about your ${mine.length} shows this week.`}
        </p>
      )}
      {ready && kind !== 'mine' && visible.length === 0 && <p className="py-14 text-center text-[14px] text-haze-400">Nothing of that sort right now.</p>}

      <ul className="space-y-3">
        {visible.slice(0, count).map(b => (
          <li key={b.link}>
            {justMuted?.link === b.link ? (
              <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-ink-900 py-1 pl-4 pr-1 text-[13px] text-haze-300">
                <span className="min-w-0 flex-1 truncate">{justMuted.name} is out of For you</span>
                <button type="button" onClick={() => { mute(justMuted.voice, false); setJustMuted(null); }}
                        className="tap px-4 font-semibold text-mint">Put back</button>
              </div>
            ) : (
              <GossCard b={b} fresh={isFresh(b)} read={readSet.has(b.link)} kept={keptSet.has(b.link)}
                        playing={playing === b.link} onPlay={() => setPlaying(b.link)} onStop={stop}
                        onRead={opened} onKeep={keep} onMore={more} mineKeys={mineKeys} homeFor={homeFor} onOpenShow={onOpen}
                        onLess={row => { mute(voiceOf(row)); setPlaying(null); setJustMuted({ link: row.link, voice: voiceOf(row), name: voiceName(row) }); }} />
            )}
          </li>
        ))}
      </ul>
      {visible.length > count && <div ref={more$} className="h-10" />}

      {down.length > 0 && (
        <p className="mt-5 flex items-start gap-1.5 text-[11.5px] leading-snug text-gold">
          <AlertCircle size={13} className="mt-px shrink-0" />
          Not answering right now: {down.map(s => s.name).join(', ')}.
        </p>
      )}
      {data?.sources?.length > 0 && (
        <p className="mt-3 text-[11px] leading-relaxed text-haze-400">Sources: {data.sources.map(s => s.name).join(', ')}.</p>
      )}
    </div>
  );
}

/** What it thinks it knows, in counts you can check, with a way to say no. */
function Tuning({ mem, rows }) {
  const names = new Map(rows.map(b => [voiceOf(b), voiceName(b)]));
  const list = Object.entries(mem.voices).sort((a, b) => b[1] - a[1]).slice(0, 12);
  for (const v of mem.muted) if (!list.some(([k]) => k === v)) list.push([v, 0]);
  return (
    <div className="mb-3 rounded-2xl border border-white/10 bg-ink-900 p-3 text-[13px]">
      <p className="font-semibold">What this feed has learned</p>
      <p className="mt-1 leading-relaxed text-haze-300">
        {list.length ? 'From what you open, on this phone. Turn anyone down and they leave For you, but stay in Top and Latest.'
          : 'It starts with your shows. After that it pays attention to what you open.'}
      </p>
      <ul className="mt-1">
        {list.map(([v, n]) => {
          const off = mem.muted.includes(v);
          return (
            <li key={v} className="flex items-center gap-2">
              <span className={`min-w-0 flex-1 truncate ${off ? 'text-haze-400 line-through' : ''}`}>{names.get(v) || v.slice(v.indexOf(':') + 1)}</span>
              <button type="button" onClick={() => mute(v, !off)} className={`tap px-3 font-semibold ${off ? 'text-mint' : 'text-haze-300'}`}>
                {off ? 'Turn back on' : 'Less of this'}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
