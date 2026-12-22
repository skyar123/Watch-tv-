import { useEffect, useState } from 'react';
import { Users, Link2, Check } from 'lucide-react';
import { useStore, actions, TOGETHER } from '../lib/store.js';

/**
 * Who is holding this phone?
 *
 * The app is one link shared by two people, and until now opening that link on
 * a second phone did nothing to say so. Both phones came up as Skylar, with no
 * household code, and nothing anywhere mentioned that there was a second person
 * or a code to enter. Two people could use it for a week, each quietly training
 * the same profile, and the Together screen would never have anything in it.
 *
 * Two things fix that, and neither of them is a tutorial.
 *
 *   1. THE LINK CARRIES THE HOUSEHOLD. Sharing the app now means sharing
 *      `…/?h=<code>`, and the second phone joins on open. "One link" was
 *      supposed to mean this and did not; the code was something you had to
 *      find in Settings, read out loud, and type in correctly on the other
 *      phone. See lib/household.js.
 *
 *   2. IT ASKS ONCE, on first open, and never again. Only who you are, because
 *      that is the one fact the app cannot work out for itself and cannot work
 *      properly without.
 */
export default function FirstRun({ onDone }) {
  const v = useStore();
  const [joined, setJoined] = useState(null);

  useEffect(() => {
    // Whether this phone arrived on a link that already names a household.
    setJoined(v.household || null);
  }, [v.household]);

  const pick = (id) => {
    actions.switchProfile(id);
    // Give this phone a household straight away so the share link always
    // exists. It costs nothing (a random id in localStorage) and it removes
    // the step where you have to go and create one before you can invite
    // anybody, which is the step people do not know is there.
    actions.ensureHousehold();
    actions.markIntroSeen();
    onDone?.();
  };

  const people = [
    { id: 'p1', ...v.profiles.p1 },
    { id: 'p2', ...v.profiles.p2 },
  ];

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-ink-950 px-safe pt-safe">
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-center px-5 py-10">
        <h1 className="text-[30px] font-bold leading-tight tracking-tight">
          Who is watching?
        </h1>
        <p className="mt-2 text-[14px] leading-relaxed text-haze-300">
          Most nights that is both of you. You each still have your own list and your
          own taste, and what you rate together teaches both.
        </p>

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={() => pick(TOGETHER)}
            className="tap flex w-full items-center gap-3 rounded-2xl border border-mint/40
                       bg-mint/[.08] px-4 py-4 text-left transition active:scale-[.99]"
          >
            <Users size={24} className="text-mint" />
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-semibold">Both of us</span>
              <span className="block text-[12px] text-haze-400">
                One feed that works for the pair. Switch any time.
              </span>
            </span>
          </button>
          {people.map(p => (
            <button
              key={p.id}
              type="button"
              onClick={() => pick(p.id)}
              className="tap flex w-full items-center gap-3 rounded-2xl border border-white/12
                         bg-white/[.04] px-4 py-4 text-left transition active:scale-[.99]"
            >
              <span className="text-[26px]" aria-hidden="true">{p.emoji}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-semibold">{p.name}</span>
                <span className="block text-[12px] text-haze-400">
                  Just {p.name}
                </span>
              </span>
            </button>
          ))}
        </div>

        {/* The honest status of the shared link, either way. */}
        <div className={`mt-6 flex items-start gap-2 rounded-xl border p-3 text-[12px] leading-snug
          ${joined ? 'border-mint/30 bg-mint/[.06] text-haze-200'
                   : 'border-white/10 bg-white/[.03] text-haze-300'}`}>
          {joined ? <Check size={14} className="mt-0.5 shrink-0 text-mint" />
                  : <Link2 size={14} className="mt-0.5 shrink-0 text-haze-400" />}
          <span>
            {joined
              ? <>This phone joined household <code className="text-mint">{joined}</code> from
                  the link, so both of your lists sync automatically.</>
              : <>To use this with someone else, open Settings and share the link with
                  the household code in it. Until then this phone keeps its lists
                  to itself.</>}
          </span>
        </div>
      </div>
    </div>
  );
}
