import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark, BookmarkCheck, EyeOff, ExternalLink, Loader2, Check,
  CalendarClock, Baby, Heart, Accessibility, ChevronDown, AlertTriangle,
  Play, ArrowLeft, Users,
} from 'lucide-react';
import { useStore, actions, watchedSet } from '../lib/store.js';
import {
  totalTime, shapeOfShow, nextEpisode, nextUnwatched, progress,
  regular, cliffhangerRisk,
} from '../lib/derive.js';
import { availability } from '../lib/providers.js';
import { kidVerdict, VERDICT_TONE } from '../lib/kidsafe.js';
import { getEnding } from '../data/curated.js';
import { getRepresentation } from '../lib/representation.js';
import { peopleFor, creditsFor, sayRole } from '../lib/people.js';
import { neighbours, factsOf } from '../lib/brain.js';
import TasteFit from './TasteFit.jsx';
import { homeOf, openIn, checkEverywhere, subscribedIds } from '../lib/services.js';
import { VideoBox, Reviews, useTrailer } from './Videos.jsx';
import { StatusBadge, ProviderRow, HoursChip, Sparkline, Unknown, Reason, Freshness } from './bits.jsx';

export default function ShowDetail({ show, enriched, loading, onClose, onOpenShow, catalogue = [] }) {
  const state = useStore();
  const [tab, setTab] = useState('about');
  const [news, setNews] = useState(null);

  const saved = Boolean(state.saved[show.key]);
  const watched = watchedSet(state, show.key);
  const time = totalTime(show);
  const shape = useMemo(() => shapeOfShow(show), [show]);
  const ending = cliffhangerRisk(show, getEnding(show.tvmazeId));
  const kid = kidVerdict(show);
  const rep = getRepresentation(show.tvmazeId);
  const avail = availability(enriched?.providers, state.services);
  const next = nextEpisode(show);
  // The feed resolves a trailer as a card arrives. Anything opened from
  // elsewhere arrives without one, so ask here.
  const asked = useTrailer(enriched?.trailerKey ? null : show);
  const trailerKey = enriched?.trailerKey || asked?.key;
  const mineIds = useMemo(() => subscribedIds(state.services), [state.services]);
  const home = homeOf(show, mineIds);
  const homeLink = openIn(show, home);
  const facts = factsOf(show);
  const alike = useMemo(() => {
    const ok = s => s.key !== show.key && !state.notForMe[s.key] && !state.watched[s.key]?.__all;
    return neighbours(show, catalogue.filter(ok), 12);
  }, [show.key, catalogue, state.notForMe, state.watched]);
  const up = show.episodes ? nextUnwatched(show, watched) : null;
  const prog = show.episodes ? progress(show, watched) : null;

  // Per-show news, fetched only when that tab is opened.
  useEffect(() => {
    if (tab !== 'news' || news) return;
    let dead = false;
    (async () => {
      try {
        const r = await fetch(`/api/news?q=${encodeURIComponent(show.name)}&limit=15`);
        const j = await r.json();
        if (!dead) setNews(j);
      } catch { if (!dead) setNews({ items: [], sources: [], error: true }); }
    })();
    return () => { dead = true; };
  }, [tab, news, show.name]);

  const hero = enriched?.backdrop || show.backdrop || show.poster;

  return (
    <div>
      <div className="relative h-44 w-full overflow-hidden">
        {hero && <img src={hero} alt="" className="h-full w-full object-cover no-drag" />}
        <div className="absolute inset-0 bg-gradient-to-t from-ink-900 via-ink-900/40 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 px-4 pb-3">
          <h1 className="text-shadow-soft text-2xl font-bold leading-tight">{show.name}</h1>
          <p className="mt-0.5 text-[12px] text-haze-300">
            {[show.premiered?.slice(0, 4), show.network, show.genres?.slice(0, 3).join(' · ')]
              .filter(Boolean).join('  ·  ')}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3">
        <StatusBadge show={show} tmdbExtra={enriched?.extra} ending={ending} size="lg" />
        {time && <HoursChip time={time} />}
        {show.rating != null && (
          <span className="chip border border-gold/25 bg-gold/10 text-gold">★ {show.rating.toFixed(1)}</span>
        )}
      </div>

      <div className="mt-3 flex gap-2 px-4">
        <button
          type="button"
          onClick={() => actions.toggleSave(show)}
          className={`tap flex-1 gap-2 rounded-xl border px-3 text-sm font-medium transition active:scale-[.98]
            ${saved ? 'border-mint/40 bg-mint/15 text-mint' : 'border-white/15 bg-white/5 text-white'}`}
        >
          {saved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
          {saved ? 'Saved' : 'Save'}
        </button>
        <button
          type="button"
          onClick={() => { actions.notForMe(show); onClose(); }}
          className="tap gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 text-sm text-haze-200
                     transition active:scale-[.98]"
        >
          <EyeOff size={17} />Not for me
        </button>
      </div>

      {/* The trailer plays right here. When none was found the button says it
          is a search, rather than promising a video that may be another show. */}
      <div className="px-4 pt-3">
        {trailerKey ? (
          <VideoBox id={trailerKey} title={`${show.name} trailer`} label="Play the trailer"
                    className="rounded-xl" />
        ) : asked === undefined && !enriched ? (
          <div className="aspect-video animate-pulse rounded-xl bg-white/[.06]" />
        ) : (
          <a
            href={`https://www.youtube.com/results?search_query=${
              encodeURIComponent(`${show.name} ${show.premiered?.slice(0, 4) || ''} trailer`)}`}
            target="_blank" rel="noreferrer"
            className="tap flex w-full gap-2 rounded-xl border border-rose-400/40 bg-rose-500/15 px-4
                       text-[14px] font-semibold text-white active:scale-[.99]"
          >
            <Play size={16} fill="currentColor" />Find the trailer on YouTube
            <ExternalLink size={13} className="text-white/60" />
          </a>
        )}
      </div>

      <div className="mt-4 flex gap-1 border-b border-white/10 px-4">
        {[['about', 'About'], ['people', 'People'], ['episodes', 'Episodes'], ['news', 'News']].map(([id, label]) => (
          <button
            key={id} type="button" onClick={() => setTab(id)}
            className={`tap px-3 text-[13px] font-medium transition
              ${tab === id ? 'border-b-2 border-white text-white' : 'text-haze-400'}`}
          >{label}</button>
        ))}
      </div>

      {tab === 'about' && (
        <div className="space-y-5 px-4 py-4">
          {/* Where can I actually watch it */}
          <Block title="Where you can watch it">
            {avail.known || !home ? <ProviderRow availability={avail} /> : (
              <p className="text-[13.5px] text-haze-200">
                {home.usually ? 'Usually' : 'At home'} on {home.name}
                {home.mine ? ', which you have.' : ', which is not one of your services.'}
              </p>
            )}
            {!avail.known && (
              <div className="mt-2 flex flex-wrap gap-2">
                {homeLink && (
                  <a href={homeLink} target="_blank" rel="noreferrer"
                     className="tap gap-1.5 rounded-xl border border-white/20 bg-white/[.07] px-3.5 text-[13px] font-medium">
                    Open {home.name}
                  </a>
                )}
                <a href={checkEverywhere(show)} target="_blank" rel="noreferrer"
                   className="tap gap-1.5 rounded-xl border border-white/15 px-3.5 text-[13px] text-haze-200">
                  Check every service <ExternalLink size={12} />
                </a>
              </div>
            )}
            {avail.known && avail.paid.length > 0 && !avail.onMine.length && (
              <p className="mt-1.5 text-[11px] text-haze-400">
                Buy or rent only on {avail.paid.slice(0, 3).map(p => p.name).join(', ')}, not
                included in a subscription.
              </p>
            )}
            {avail.known && (
              <p className="mt-1.5 text-[10px] text-haze-400">
                Availability from JustWatch via TMDB
                {avail.fetchedAt && ` · checked ${new Date(avail.fetchedAt).toLocaleString()}`}
              </p>
            )}
            {avail.link && (
              <a href={avail.link} target="_blank" rel="noreferrer"
                 className="mt-2 inline-flex items-center gap-1 text-[12px] text-mint">
                Open on JustWatch <ExternalLink size={12} />
              </a>
            )}
          </Block>

          <Block title="What people say">
            <Reviews show={show} />
          </Block>

          {alike.length > 0 && (
            <Block title="People who love this also love">
              <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1">
                {alike.map(({ show: s }) => (
                  <button key={s.key} type="button" onClick={() => onOpenShow?.(s)}
                          className="w-[92px] shrink-0 text-left active:opacity-80">
                    <img src={s.poster} alt="" loading="lazy"
                         className="aspect-[2/3] w-full rounded-lg object-cover no-drag" />
                    <span className="mt-1 line-clamp-2 text-[11.5px] leading-tight text-haze-200">{s.name}</span>
                  </button>
                ))}
              </div>
            </Block>
          )}

          {/* Is it finished, and does it land */}
          <Block title="Is it finished?">
            <StatusBadge show={show} tmdbExtra={enriched?.extra} ending={ending} />
            {ending && (
              <div className="mt-2">
                <Reason confidence={ending.confidence}>{ending.why}</Reason>
                <p className="mt-1 text-[10px] text-haze-400">Source: {ending.source}</p>
              </div>
            )}
            {!enriched?.extra?.available && (
              <p className="mt-2">
                <Unknown>
                  TVmaze has no cancelled status, so a cancellation can only be confirmed
                  from TMDB, which is unavailable on this deploy.
                </Unknown>
              </p>
            )}
          </Block>

          {/* How long is this */}
          {time && (
            <Block title="How long is this">
              <p className="text-2xl font-semibold">
                {time.hours < 1 ? `${time.minutes} minutes`
                  : `${time.hours < 10 ? time.hours.toFixed(1) : Math.round(time.hours)} hours`}
              </p>
              <p className="mt-0.5 text-[12px] text-haze-300">{time.note}</p>
              {time.basis !== 'exact' && (
                <p className="mt-1 text-[11px] text-gold/90">
                  This is an estimate — not every episode carries a runtime.
                </p>
              )}
            </Block>
          )}

          {/* Does it get good, and when */}
          {shape ? (
            <Block title="Does it get good?">
              {shape.notes.length > 0 ? (
                <div className="space-y-2">
                  {shape.notes.map((n, i) => (
                    <div key={i}>
                      <p className="text-[13.5px] font-medium">{n.text}</p>
                      <Reason confidence={n.confidence}>{n.detail}</Reason>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-haze-300">
                  No clear pattern across seasons — it stays roughly where it starts.
                </p>
              )}

              <div className="mt-3 space-y-1.5">
                {shape.stats.seasons.map(s => (
                  <div key={s.season} className="flex items-center gap-3">
                    <span className="w-8 shrink-0 text-[11px] text-haze-400">S{s.season}</span>
                    <span className="shrink-0 text-mint"><Sparkline season={s} /></span>
                    <span className="text-[11px] tabular-nums text-haze-300">
                      {s.avg.toFixed(1)}
                      <span className="ml-1 text-haze-400">
                        ({s.min.toFixed(1)}–{s.max.toFixed(1)})
                      </span>
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[10px] text-haze-400">
                Drawn against this show's own range ({shape.stats.scaleLo.toFixed(1)}–
                {shape.stats.scaleHi.toFixed(1)}), not 0–10, or every show would be a flat
                line. {shape.stats.rated} of {shape.stats.total} episodes are rated.
                Ratings from TVmaze.
              </p>
            </Block>
          ) : facts?.seasonRatings?.length > 1 ? (
            <Block title="Does it get good?">
              <p className="text-[13px] text-haze-200">
                {facts.seasonRatings.map((q, i) => q ? `Season ${i + 1}: ${(+q).toFixed(1)}` : null)
                  .filter(Boolean).join(' · ')}
              </p>
              <p className="mt-1 text-[11px] text-haze-400">Average episode rating on IMDb.</p>
            </Block>
          ) : show.episodes && (
            <Block title="Does it get good?">
              <Unknown>Fewer than three rated episodes, so there is not enough to say.</Unknown>
            </Block>
          )}

          {/* Kid-friendly, judged on content */}
          <Block title="Kid-friendly?" icon={<Baby size={13} />}>
            <p className={`text-[13.5px] font-medium ${{
              good: 'text-mint', warn: 'text-gold', bad: 'text-pop-soft', muted: 'text-haze-300',
            }[VERDICT_TONE[kid.verdict]]}`}>
              {kid.headline}
            </p>
            <p className="mt-1 text-[12.5px] leading-snug text-haze-300">{kid.why}</p>
            {kid.contains?.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {kid.contains.map(c => (
                  <span key={c.what} className="chip border border-white/12 bg-white/5 text-haze-200">
                    {c.what}{c.level === 'heavy' && ' · sustained'}
                  </span>
                ))}
              </div>
            )}
            {kid.absent?.length > 0 && (
              <p className="mt-1.5 text-[11px] text-mint/80">
                Checked and not present: {kid.absent.join(', ')}.
              </p>
            )}
            {kid.certificate && (
              <p className="mt-1.5 text-[10px] text-haze-400">
                Certificate is {kid.certificate}; the judgement above is about content, not the certificate.
              </p>
            )}
          </Block>

          {/* Representation */}
          <Block title="Representation" icon={<Heart size={13} />}>
            {rep?.queer && (
              <RepRow icon={<Heart size={13} />} label="Queer" entry={rep.queer} checked={rep.checked} />
            )}
            {rep?.disability && (
              <RepRow icon={<Accessibility size={13} />} label="Disability"
                      entry={rep.disability} checked={rep.checked} />
            )}
            {!rep && (
              <Unknown>
                Not listed under any queer or disability category on Wikipedia, and not checked
                by hand. That is an absence of evidence, not evidence of absence.
              </Unknown>
            )}
          </Block>

          {show._terms?.length > 0 && (
            <Block title="Why this is in your feed">
              <p className="mb-2 text-[12.5px] leading-snug text-haze-200">{show._why}</p>
              <ul className="space-y-1">
                {show._terms.filter(t => Math.abs(t.value) >= 0.3).map((t, i) => (
                  <li key={i} className="flex items-baseline gap-2 text-[12px]">
                    <span className={`w-11 shrink-0 text-right font-mono tabular-nums
                      ${t.value > 0 ? 'text-mint' : 'text-pop-soft'}`}>
                      {t.value > 0 ? '+' : ''}{t.value}
                    </span>
                    <span className="text-haze-200">
                      {t.person && <span className="text-haze-400">{t.person}: </span>}
                      {t.why || t.name}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[10.5px] leading-snug text-haze-400">
                These add up to the position this show has in your feed. Nothing is
                hidden and there is no match percentage — a percentage is a number
                you cannot argue with, and every line here you can.
                {show._confidence === 'guessing' &&
                  ' Confidence is low: mark some episodes watched and this sharpens.'}
              </p>
            </Block>
          )}

          {show._warnings?.length > 0 && (
            <Block title="Before you start">
              <ul className="space-y-1.5">
                {show._warnings.map((w, i) => (
                  <li key={i} className="flex items-start gap-1.5 text-[12.5px] leading-snug text-gold">
                    <AlertTriangle size={12} className="mt-0.5 shrink-0" />{w}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-[10.5px] text-haze-400">
                A recommender paid to keep you watching would not show you this.
              </p>
            </Block>
          )}

          <TasteFit show={show} />
          {show.summary && (
            <Block title="What it is">
              <p className="text-[13.5px] leading-relaxed text-haze-200">{show.summary}</p>
            </Block>
          )}

          {enriched?.trailerKey && enriched.trailerSource === 'youtube-search' && (
            <Block title="About that trailer">
              <p className="text-[12.5px] leading-snug text-haze-200">
                Matched by searching YouTube, not confirmed by a database:
                “{enriched.trailerTitle}”{enriched.trailerChannel ? ` from ${enriched.trailerChannel}` : ''}.
              </p>
              <Reason confidence={enriched.trailerConfidence}>
                {enriched.trailerConfidence === 'high'
                  ? 'The title leads with this show and the channel is the network that made it.'
                  : 'A reasonable match, but nothing verified that this is the right video.'}
              </Reason>
              <a href={`https://www.youtube.com/watch?v=${enriched.trailerKey}`}
                 target="_blank" rel="noreferrer"
                 className="mt-1 inline-flex items-center gap-1 text-[12px] text-mint">
                Check it on YouTube <ExternalLink size={12} />
              </a>
            </Block>
          )}

          {enriched?.matchConfidence === 'low' && (
            <p className="text-[11px] text-gold/90">
              TMDB data on this page came from a title-only match, so it may be the wrong show.
            </p>
          )}
        </div>
      )}

      {tab === 'people' && (
        <PeopleTab show={show} onOpenShow={onOpenShow} />
      )}

      {tab === 'episodes' && (
        <EpisodeList show={show} watched={watched} loading={loading}
                     next={next} up={up} prog={prog} />
      )}

      {tab === 'news' && (
        <div className="px-4 py-4">
          {!news && <Loading label="Searching the feeds…" />}
          {news?.items?.length === 0 && (
            <Unknown>No recent articles mentioning {show.name} in the feeds.</Unknown>
          )}
          <div className="space-y-3">
            {news?.items?.map(item => (
              <a key={item.url} href={item.url} target="_blank" rel="noreferrer"
                 className="block rounded-xl border border-white/10 bg-white/[.03] p-3 active:bg-white/[.07]">
                <p className="text-[13.5px] font-medium leading-snug">{item.title}</p>
                <p className="mt-1 text-[11px] text-haze-400">
                  {item.source}
                  {item.sourceTag === 'queer' && <span className="ml-1.5 text-pop-soft">🏳️‍🌈</span>}
                  {item.publishedAt && ` · ${new Date(item.publishedAt).toLocaleDateString()}`}
                </p>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Block({ title, icon, children }) {
  return (
    <section>
      <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase
                     tracking-wider text-haze-400">
        {icon}{title}
      </h3>
      {children}
    </section>
  );
}

/**
 * The tier is on the chip, not buried. "A human read this and wrote down why"
 * and "Wikipedia files it here" are different claims and the difference is the
 * whole reason both are shown.
 */
/**
 * The tier is on the chip, not buried. "A person read this and wrote down why",
 * "a database says this is what the show is about" and "a genre tag that also
 * covers one recurring character" are three different claims, and conflating
 * them is exactly how a representation tag becomes worthless.
 */
const TIER_STYLE = {
  checked:  'border-pop/40 bg-pop/10 text-pop-soft',
  about:    'border-mint/35 bg-mint/10 text-mint',
  features: 'border-white/15 bg-white/5 text-haze-200',
};
const TIER_LABEL = { checked: 'checked by hand', about: 'about this', features: 'features this' };

function RepRow({ icon, label, entry, checked }) {
  return (
    <div className="mb-2.5 last:mb-0">
      <span className={`chip border ${TIER_STYLE[entry.tier] || TIER_STYLE.features}`}>
        {icon}{label} · {TIER_LABEL[entry.tier] || entry.level}
      </span>
      <p className="mt-1.5 text-[12.5px] leading-snug text-haze-200">{entry.why}</p>
      <p className="mt-0.5 text-[10px] text-haze-400">
        {entry.tier === 'checked'
          ? `Checked by hand, ${checked}.`
          : <>
              From {entry.source === 'wikidata' ? 'Wikidata' : 'Wikipedia'}
              {entry.link && <>
                {' · '}<a href={entry.link} target="_blank" rel="noreferrer" className="text-mint">
                  check it
                </a>
              </>}
              {entry.uncertainMatch &&
                ' · matched on title alone, so it could be a different show of the same name'}
            </>}
      </p>
    </div>
  );
}

function Loading({ label }) {
  return (
    <div className="flex items-center gap-2 py-6 text-haze-400">
      <Loader2 size={16} className="animate-spin" /><span className="text-[13px]">{label}</span>
    </div>
  );
}

/** The episode tracker: where you are, what is next, when it airs. */
function EpisodeList({ show, watched, loading, next, up, prog }) {
  const [openSeason, setOpenSeason] = useState(null);
  const eps = regular(show.episodes);

  useEffect(() => { if (up && openSeason == null) setOpenSeason(up.season); }, [up, openSeason]);

  if (loading) return <div className="px-4"><Loading label="Loading episodes…" /></div>;
  if (!eps.length) return <div className="px-4 py-4"><Unknown>No episode data.</Unknown></div>;

  const seasons = [...new Set(eps.map(e => e.season))].sort((a, b) => a - b);

  return (
    <div className="px-4 py-4">
      {prog && (
        <div className="mb-4 rounded-xl border border-white/10 bg-white/[.03] p-3">
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] font-medium">
              {prog.done} of {prog.total} episodes
            </span>
            <span className="text-[11px] text-haze-400">{Math.round(prog.pct * 100)}%</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-mint transition-all"
                 style={{ width: `${prog.pct * 100}%` }} />
          </div>
          {up && (
            <p className="mt-2 text-[12.5px] text-haze-200">
              Up next: <span className="font-medium text-white">
                S{up.season}E{up.number} — {up.name}</span>
            </p>
          )}
          {next && (
            <p className="mt-1 flex items-center gap-1.5 text-[12px] text-mint">
              <CalendarClock size={12} />
              S{next.season}E{next.number} airs {new Date(next.airsAt).toLocaleDateString(undefined,
                { weekday: 'short', month: 'short', day: 'numeric' })}
            </p>
          )}
        </div>
      )}

      {seasons.map(s => {
        const list = eps.filter(e => e.season === s).sort((a, b) => a.number - b.number);
        const done = list.filter(e => watched.has(e.id)).length;
        const open = openSeason === s;
        return (
          <div key={s} className="mb-2 overflow-hidden rounded-xl border border-white/10">
            <button
              type="button"
              onClick={() => setOpenSeason(open ? null : s)}
              className="flex w-full items-center justify-between px-3 py-3 text-left active:bg-white/5"
              style={{ minHeight: 44 }}
            >
              <span className="text-[13.5px] font-medium">Season {s}</span>
              <span className="flex items-center gap-2 text-[11px] text-haze-400">
                {done}/{list.length}
                <ChevronDown size={15} className={`transition ${open ? 'rotate-180' : ''}`} />
              </span>
            </button>
            {open && (
              <ul className="border-t border-white/10">
                {list.map(e => {
                  const on = watched.has(e.id);
                  const future = e.airsAt && e.airsAt > Date.now();
                  return (
                    <li key={e.id} className="flex items-start gap-2 border-b border-white/5 px-2 py-1.5 last:border-0">
                      <button
                        type="button"
                        onClick={() => actions.markWatched(show.key, e.id, !on)}
                        onDoubleClick={() => actions.markThrough(show.key, eps, e)}
                        aria-label={on ? `Mark S${e.season}E${e.number} unwatched` : `Mark S${e.season}E${e.number} watched`}
                        className={`tap shrink-0 rounded-lg border transition active:scale-90
                          ${on ? 'border-mint/40 bg-mint/20 text-mint' : 'border-white/15 text-haze-400'}`}
                      >
                        <Check size={16} />
                      </button>
                      <div className="min-w-0 flex-1 py-1.5">
                        <p className={`truncate text-[13px] ${on ? 'text-haze-400 line-through' : ''}`}>
                          <span className="tabular-nums text-haze-400">{e.number}.</span> {e.name}
                        </p>
                        <p className="text-[11px] text-haze-400">
                          {e.airdate || 'no air date'}
                          {e.runtime ? ` · ${e.runtime} min` : ''}
                          {e.rating != null ? ` · ★ ${e.rating.toFixed(1)}` : ' · not rated'}
                          {future && ' · upcoming'}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
      <p className="mt-2 text-[10px] text-haze-400">
        Tap to mark one episode. Double-tap to mark everything up to it. Stored on this phone only.
      </p>
    </div>
  );
}

/**
 * Who made this, and what else they made.
 *
 * The thing a catalogue can do that a streaming service will not: tell you the
 * person who created the show you loved also made four others, three of which
 * are on a service the streamer would rather you forgot about.
 *
 * Loaded when the tab is opened rather than with the show, because it is two
 * more requests per show and most people never ask.
 */
function PeopleTab({ show, onOpenShow }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [person, setPerson] = useState(null);      // the one being followed

  useEffect(() => {
    let dead = false;
    setData(null); setError(null); setPerson(null);
    peopleFor(show.tvmazeId)
      .then(r => { if (!dead) (r.meta.ok ? setData(r) : setError('TVmaze did not answer.')); })
      .catch(e => { if (!dead) setError(e.message); });
    return () => { dead = true; };
  }, [show.tvmazeId]);

  if (person) return <PersonView person={person} onBack={() => setPerson(null)} onOpenShow={onOpenShow} />;

  if (error) {
    return <p className="px-4 py-6 text-[13px] text-haze-400">
      Could not load the cast and crew right now. {error}
    </p>;
  }
  if (!data) {
    return <div className="flex items-center gap-2 px-4 py-8 text-haze-400">
      <Loader2 size={15} className="animate-spin" />
      <span className="text-[13px]">Looking up who made this…</span>
    </div>;
  }

  const { cast, crew } = data;
  if (!cast.length && !crew.length) {
    return <p className="px-4 py-6 text-[13px] text-haze-400">
      TVmaze has no cast or crew recorded for this show.
    </p>;
  }

  return (
    <div className="space-y-5 px-4 py-4">
      {crew.length > 0 && (
        <Block title="Made by" icon={<Users size={13} />}>
          <div className="flex flex-wrap gap-2">
            {crew.slice(0, 8).map(p => (
              <PersonChip key={p.id} person={p} sub={p.role} onClick={() => setPerson(p)} />
            ))}
          </div>
        </Block>
      )}
      {cast.length > 0 && (
        <Block title="In it">
          <div className="flex flex-wrap gap-2">
            {cast.slice(0, 14).map(p => (
              <PersonChip
                key={p.id} person={p}
                sub={[p.character, p.voice ? 'voice' : null, p.self ? 'as themselves' : null]
                  .filter(Boolean).join(' · ')}
                onClick={() => setPerson(p)}
              />
            ))}
          </div>
        </Block>
      )}
      <p className="text-[11px] leading-snug text-haze-400">
        Tap anyone to see everything else they made or appeared in. Cast order is
        TVmaze's billing order; crew is filtered to the roles that tell you
        something about the show rather than every production credit.
      </p>
    </div>
  );
}

function PersonChip({ person, sub, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${person.name}${sub ? `, ${sub}` : ''}. See everything they made.`}
      className="tap flex max-w-full items-center gap-2 rounded-full border border-white/12
                 bg-white/[.04] py-1 pl-1 pr-3 text-left transition active:scale-95"
    >
      {person.image
        ? <img src={person.image} alt="" loading="lazy"
               className="h-8 w-8 shrink-0 rounded-full object-cover no-drag" />
        : <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10
                           text-[11px] text-haze-300">
            {person.name.slice(0, 1)}
          </span>}
      <span className="min-w-0">
        <span className="block truncate text-[12.5px] font-medium">{person.name}</span>
        {sub && <span className="block truncate text-[10.5px] text-haze-400">{sub}</span>}
      </span>
    </button>
  );
}

/** Everything one person did, newest first. */
function PersonView({ person, onBack, onOpenShow }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let dead = false;
    setData(null); setError(null);
    creditsFor(person.id)
      .then(r => { if (!dead) (r.ok ? setData(r) : setError('TVmaze did not answer.')); })
      .catch(e => { if (!dead) setError(e.message); });
    return () => { dead = true; };
  }, [person.id]);

  return (
    <div className="px-4 py-4">
      <button type="button" onClick={onBack}
              className="tap -ml-2 mb-3 flex items-center gap-1.5 pr-3 text-[13px] text-haze-300">
        <ArrowLeft size={15} />Back to the cast
      </button>

      <div className="mb-4 flex items-center gap-3">
        {person.image
          ? <img src={person.image} alt="" className="h-14 w-14 rounded-full object-cover no-drag" />
          : <span className="grid h-14 w-14 place-items-center rounded-full bg-white/10 text-lg">
              {person.name.slice(0, 1)}
            </span>}
        <div>
          <h3 className="text-[19px] font-semibold leading-tight">{person.name}</h3>
          {(person.role || person.character) && (
            <p className="text-[12px] text-haze-400">
              {person.role || person.character}{person.character && person.role ? '' : ' here'}
            </p>
          )}
        </div>
      </div>

      {error && <p className="text-[13px] text-haze-400">Could not load their credits. {error}</p>}
      {!data && !error && (
        <div className="flex items-center gap-2 py-6 text-haze-400">
          <Loader2 size={15} className="animate-spin" />
          <span className="text-[13px]">Looking up what else they did…</span>
        </div>
      )}

      {data && (
        data.credits.length <= 1 ? (
          <p className="text-[13px] text-haze-400">
            TVmaze has nothing else recorded for {person.name}.
          </p>
        ) : (
          <>
            <p className="mb-2 text-[12px] text-haze-400">
              {data.credits.length} credits on TVmaze
            </p>
            <div className="space-y-1.5">
              {data.credits.slice(0, 60).map(c => (
                <button
                  key={c.key} type="button"
                  onClick={() => onOpenShow?.(c)}
                  className="tap flex w-full items-center gap-3 rounded-xl border border-white/8
                             bg-white/[.03] p-2 text-left transition active:scale-[.99]"
                >
                  {c.poster
                    ? <img src={c.poster} alt="" loading="lazy"
                           className="h-14 w-[38px] shrink-0 rounded object-cover no-drag" />
                    : <span className="h-14 w-[38px] shrink-0 rounded bg-white/8" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{c.name}</span>
                    <span className="block truncate text-[11px] text-haze-400">
                      {sayRole(c.role)}
                      {c.year ? ` · ${c.year}` : ''}
                      {c.network ? ` · ${c.network}` : ''}
                    </span>
                  </span>
                  {c.rating != null && (
                    <span className="shrink-0 text-[11.5px] text-gold">★ {c.rating.toFixed(1)}</span>
                  )}
                </button>
              ))}
            </div>
          </>
        )
      )}
    </div>
  );
}
