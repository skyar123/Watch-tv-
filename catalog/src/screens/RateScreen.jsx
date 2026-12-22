import { useMemo, useRef, useState } from 'react';
import { Heart, Smile, Frown, EyeOff, Bookmark, Undo2, Minus, Plus } from 'lucide-react';
import { useStore, actions, getRaw, mind, pairMind, TOGETHER } from '../lib/store.js';
import { learnTags, ratingsOf, tagsOf, tagScore, LABEL, TAGS } from '../lib/tags.js';
import { askable, nextToAsk, guess, changes, cutoffs } from '../lib/learn.js';

/**
 * Ten quick shows, and the app calls each one before you do.
 *
 * Rating things for a machine is a chore. Being guessed at is a game: you want
 * to see whether it knows you, and catching it out is the most useful thing you
 * can do. Every answer changes the weights straight away, so the next question
 * and the next guess already know.
 */
const ROUND = 10;
const SAY = { loved: 'love it', fine: 'find it fine', meh: 'find it meh' };
const SAID = { loved: 'Loved', fine: 'Fine', meh: 'Meh' };
const BUTTONS = [
  { v: 'loved', Icon: Heart, tone: 'bg-pop text-ink-950' },
  { v: 'fine', Icon: Smile, tone: 'bg-white/[.14] text-white' },
  { v: 'meh', Icon: Frown, tone: 'bg-white/[.14] text-white' },
];
const list = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** What is known about whoever is rating: one of you, or the pair. */
const read = who => (who === TOGETHER ? pairMind() : mind(getRaw().profiles[who]));
const modelOf = p => learnTags(ratingsOf(p), p.taste?.tags);

export default function RateScreen({ catalogue, onClose, onOpen }) {
  const state = useStore();
  const people = [[TOGETHER, { name: 'Both of us', emoji: '🛋️' }],
    ...Object.entries(state.profiles).filter(([k]) => k !== TOGETHER)];
  const [who, setWho] = useState(state.profileId);
  const [tab, setTab] = useState('play');
  const [round, setRound] = useState(0);
  const me = useMemo(() => read(who), [state, who]);
  return (
    <div className="px-4 pb-8">
      <div className="flex flex-wrap items-center gap-2 pt-1" role="group" aria-label="Who is rating">
        {people.map(([id, p]) => (
          <button key={id} type="button" aria-pressed={who === id} onClick={() => setWho(id)}
            className={`tap gap-1.5 rounded-full border px-3.5 text-[14px]
              ${who === id ? 'border-white bg-white font-semibold text-ink-950' : 'border-white/15 text-haze-200'}`}>
            <span aria-hidden="true">{p.emoji}</span>{p.name}
          </button>
        ))}
        <button type="button" onClick={() => setTab(tab === 'play' ? 'learned' : 'play')}
                className="tap ml-auto text-[13px] text-mint">
          {tab === 'play' ? 'What it knows' : 'Back to the round'}
        </button>
      </div>
      {tab === 'play'
        ? <Round key={`${who}-${round}`} who={who} me={me} catalogue={catalogue} onAgain={() => setRound(r => r + 1)}
                 onClose={onClose} onOpen={onOpen} />
        : <Learned who={who} me={me} />}
    </div>
  );
}

function Round({ who, me, catalogue, onAgain, onClose, onOpen }) {
  const start = useMemo(() => ({ model: modelOf(me), rated: new Set([...ratingsOf(me).keys()]) }), []);
  const cands = useMemo(() => askable(catalogue), [catalogue]);
  const byKey = useMemo(() => new Map(catalogue.map(s => [s.key, s])), [catalogue]);
  const [done, setDone] = useState([]);           // [{ show, v, g }]
  const [reveal, setReveal] = useState(null);
  const recent = useRef([]);
  const undo = useRef(null);

  const pick = () => {
    const p = read(who);
    const model = modelOf(p);
    const known = ratingsOf(p);
    // A plain "Seen it" is worth asking about; a real rating is not.
    const skip = new Set([...known].filter(([, r]) => r.w >= 1).map(([k]) => k));
    for (const k of Object.keys(p.unseen || {})) skip.add(k);
    for (const k of Object.keys(p.notForMe || {})) skip.add(k);
    const of = keys => keys.map(k => byKey.get(k)).filter(Boolean);
    const show = nextToAsk(cands, model, { skip, recent: recent.current,
      loves: of([...known].filter(([, r]) => r.v !== 'meh').map(([k]) => k)),
      unseen: of(Object.keys(p.unseen || {}).slice(-30)) });
    return show && { show, g: known.size >= 5 ? guess(show, model, cutoffs(model)) : null };
  };
  const [q, setQ] = useState(pick);

  const next = () => { recent.current.push(q.show); setQ(pick()); };
  const rate = v => {
    undo.current = { p: getRaw().profiles[who], q, done, reveal };
    const hit = q.g ? q.g.v === v : null;
    actions.rate(who, q.show, v, { hit });
    setDone(d => [...d, { show: q.show, v, g: q.g?.v ?? null }]);
    setReveal({ name: q.show.name, v, g: q.g?.v, hit });
    next();
  };
  const skip = want => {
    undo.current = { p: getRaw().profiles[who], q, done, reveal };
    actions.notSeen(who, q.show, { want }); setReveal(null); next();
  };
  const back = () => {
    const u = undo.current; if (!u) return;
    undo.current = null; recent.current.pop();
    actions.restoreProfile(who, u.p); setQ(u.q); setDone(u.done); setReveal(u.reveal);
  };

  if (done.length >= ROUND || !q) {
    return <Result {...{ who, me, start, done, catalogue, onAgain, onClose, onOpen }} more={Boolean(q)} />;
  }
  const { show, g } = q;
  return (
    <div>
      <div className="mt-3 flex items-center gap-2">
        <div className="flex flex-1 gap-1" role="img" aria-label={`${done.length} of ${ROUND} rated`}>
          {Array.from({ length: ROUND }, (_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i >= done.length ? 'bg-white/12'
              : done[i].g && done[i].g === done[i].v ? 'bg-mint' : 'bg-white/50'}`} />
          ))}
        </div>
        <button type="button" onClick={back} disabled={!undo.current} aria-label="Undo the last answer"
                className="tap -mr-2 text-haze-300 disabled:opacity-30"><Undo2 size={18} /></button>
      </div>
      <p className="min-h-[20px] text-[13px]" aria-live="polite">
        {reveal && (reveal.g
          ? reveal.hit ? <span className="text-mint">It said you would {SAY[reveal.g]}. Called it.</span>
                       : <span className="text-gold">It guessed {SAID[reveal.g].toLowerCase()} for {reveal.name}. Now it knows.</span>
          : <span className="text-haze-300">Noted.</span>)}
      </p>

      <div key={show.key} className="mt-2 flex animate-rise flex-col items-center text-center">
        <img src={show.poster} alt=""
             className="aspect-[2/3] max-h-[38vh] rounded-2xl object-cover no-drag ring-1 ring-white/10" />
        <h2 className="mt-3 text-[22px] font-bold leading-tight">{show.name}</h2>
        <p className="mt-0.5 text-[12.5px] text-haze-400">
          {[show.premiered?.slice(0, 4), show.network].filter(Boolean).join(' · ')}
        </p>
        <p className="mt-1 text-[13px] text-haze-300">
          {g ? 'It has made its guess. What did you think?' : 'What did you think?'}
        </p>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {BUTTONS.map(({ v, Icon, tone }) => (
          <button key={v} type="button" onClick={() => rate(v)}
                  className={`flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-2xl text-[15px]
                              font-bold active:scale-95 ${tone}`}>
            <Icon size={19} />{SAID[v]}
          </button>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => skip(false)}
                className="tap gap-1.5 rounded-2xl border border-white/15 text-[14px] text-haze-200 active:bg-white/10">
          <EyeOff size={15} />Not seen it
        </button>
        <button type="button" onClick={() => skip(true)}
                className="tap gap-1.5 rounded-2xl border border-white/15 text-[14px] text-haze-200 active:bg-white/10">
          <Bookmark size={15} />Want to
        </button>
      </div>
    </div>
  );
}

function Result({ me, start, done, catalogue, onAgain, onClose, onOpen, more }) {
  const now = useMemo(() => modelOf(me), [me]);
  const called = done.filter(d => d.g), hits = called.filter(d => d.g === d.v).length;
  const past = (me.guesses || []).slice(-50), before = past.slice(0, Math.max(0, past.length - called.length));
  const pct = xs => Math.round(100 * xs.filter(x => x.hit).length / xs.length);
  const moved = changes(start.model, now);
  // Shows whose score rose most because of this round.
  const risers = useMemo(() => catalogue
    .filter(s => tagsOf(s)?.sure && s.poster && s.language === 'English' && !me.watched?.[s.key]?.__all
      && !me.notForMe?.[s.key] && !me.unseen?.[s.key])
    .map(s => ({ s, to: tagScore(s, now), from: tagScore(s, start.model) }))
    .map(x => ({ ...x, by: x.to.lift - x.from.lift }))
    .filter(x => x.by > 0.01 && x.to.score >= 60)
    .sort((a, b) => b.by * b.to.score - a.by * a.to.score).slice(0, 3), [now]);

  return (
    <div className="pt-5">
      <h2 className="text-[26px] font-bold leading-tight">
        {!done.length ? 'Nothing left to ask' : called.length ? `It called ${hits} of ${called.length}` : 'Good start'}
      </h2>
      <p className="mt-1 text-[14px] leading-snug text-haze-300">
        {!done.length ? 'You have been through every well known show it can ask about.'
          : before.length >= 5
            ? `Over your last ${past.length} ratings it is right ${pct(past)}% of the time. Before this round it was ${pct(before)}%.`
            : `${now.n} shows rated. Guessing at random between the three would get about a third.`}
      </p>
      {moved.length > 0 && (
        <section className="mt-5">
          <h3 className="mb-1.5 text-[15px] font-bold">What changed</h3>
          <ul className="space-y-1.5 text-[14px] leading-snug">
            {moved.map(c => (
              <li key={c.tag} className="flex items-start gap-2">
                <span className={c.by > 0 ? 'text-mint' : 'text-pop-soft'}>{c.by > 0 ? '▲' : '▼'}</span>
                <span><span className="font-semibold">{LABEL[c.tag][0].toUpperCase() + LABEL[c.tag].slice(1)}</span>
                  {c.by > 0 ? ' counts for more now' : ' counts for less now'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {risers.length > 0 && (
        <section className="mt-5">
          <h3 className="mb-2 text-[15px] font-bold">Moving up because of it</h3>
          <div className="grid grid-cols-3 gap-2.5">
            {risers.map(({ s }) => (
              <button key={s.key} type="button" onClick={() => onOpen(s)} className="min-w-0 text-left active:opacity-80">
                <img src={s.poster} alt="" className="aspect-[2/3] w-full rounded-xl object-cover no-drag" />
                <span className="mt-1 line-clamp-2 text-[12.5px] font-medium leading-tight">{s.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <div className="mt-6 grid gap-2">
        {more && <button type="button" onClick={onAgain}
          className="min-h-[54px] rounded-2xl bg-pop text-[16px] font-bold text-ink-950 active:scale-[.98]">Ten more</button>}
        <button type="button" onClick={onClose}
          className="min-h-[50px] rounded-2xl border border-white/15 text-[15px] font-medium">Done</button>
      </div>
    </div>
  );
}

/** Every weight, what it rests on, and a way to overrule it. */
function Learned({ who, me }) {
  const m = useMemo(() => modelOf(me), [me]);
  const rows = TAGS.map(t => ({ t, w: m.weights[t], e: m.evidence[t] }))
    .filter(r => r.e.n > 0 || r.w).sort((a, b) => b.w - a.w);
  const top = Math.max(0.5, ...rows.map(r => Math.abs(r.w)));
  if (m.n < 3) return <p className="py-8 text-[14px] text-haze-300">Rate a few shows first and this fills in.</p>;
  const up = rows.filter(r => r.w > 0.3).slice(0, 3).map(r => LABEL[r.t]);
  const down = rows.filter(r => r.w < -0.3).slice(-3).reverse().map(r => LABEL[r.t]);
  return (
    <div className="pt-4">
      <p className="text-[15px] leading-snug">
        {up.length > 0 && <>You go for <span className="text-mint">{list(up)}</span>. </>}
        {down.length > 0 && <>You cool on <span className="text-pop-soft">{list(down)}</span>.</>}
      </p>
      <p className="mt-1 text-[12.5px] leading-snug text-haze-400">
        From {m.n} shows. The counts are loved, fine and meh. If one looks wrong, turn it up or down.
      </p>
      <ul className="mt-3 divide-y divide-white/[.07]">
        {rows.map(({ t, w, e }) => (
          <li key={t} className="flex items-center gap-2 py-1">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px]">{LABEL[t][0].toUpperCase() + LABEL[t].slice(1)}</p>
              <div className="mt-1 flex items-center gap-2">
                <div className="relative h-1.5 w-28 rounded-full bg-white/10">
                  <span className={`absolute top-0 h-full rounded-full ${w >= 0 ? 'left-1/2 bg-mint' : 'right-1/2 bg-pop'}`}
                        style={{ width: `${50 * Math.abs(w) / top}%` }} />
                </div>
                <span className="text-[11.5px] tabular-nums text-haze-400">{e.loved} / {e.fine} / {e.meh}</span>
              </div>
            </div>
            <button type="button" className="tap rounded-full text-haze-200 active:bg-white/10"
                    aria-label={`Less: ${LABEL[t]}`} onClick={() => actions.nudgeTag(who, t, -0.15)}><Minus size={17} /></button>
            <button type="button" className="tap rounded-full text-haze-200 active:bg-white/10"
                    aria-label={`More: ${LABEL[t]}`} onClick={() => actions.nudgeTag(who, t, 0.15)}><Plus size={17} /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}
