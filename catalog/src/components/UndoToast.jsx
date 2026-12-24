import { useEffect } from 'react';
import { Undo2, Heart, X } from 'lucide-react';
import { useStore, actions } from '../lib/store.js';

/**
 * Undo for the last answer.
 *
 * It used to sit for five seconds on top of the feed's own buttons, so rating
 * one show locked you out of rating the next. Now it is a small pill at the
 * top, clear of everything you tap, gone in two and a half seconds or the
 * moment you touch anything else. Only the pill itself takes a touch.
 */
export const WINDOW_MS = 2500;

export default function UndoToast() {
  const last = useStore().lastAction;

  useEffect(() => {
    if (!last) return undefined;
    const left = WINDOW_MS - (Date.now() - last.at);
    if (left <= 0) { actions.clearLastAction(); return undefined; }
    const t = setTimeout(() => actions.clearLastAction(), left);
    const away = e => { if (!e.target.closest?.('[data-undo]')) actions.clearLastAction(); };
    // The tap that caused this is still finishing when the pill appears.
    const arm = setTimeout(() => window.addEventListener('pointerdown', away, { passive: true }), 0);
    return () => { clearTimeout(t); clearTimeout(arm); window.removeEventListener('pointerdown', away); };
  }, [last]);

  if (!last || Date.now() - last.at >= WINDOW_MS) return null;

  const liked = last.kind === 'save' || last.kind === 'loved' || last.v === 'loved';
  const word = last.kind === 'save' ? 'Saved' : last.kind === 'hide' ? 'Hidden'
    : { loved: 'Loved', fine: 'Fine', meh: 'Meh' }[last.v] || (last.kind === 'loved' ? 'Loved' : 'Seen');
  return (
    <div className="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-safe"
         style={{ top: 'calc(env(safe-area-inset-top) + 3.4rem)' }}>
      <button type="button" data-undo onClick={() => actions.undoLast()}
              aria-label={`${word} ${last.name}. Undo`}
              className="tap pointer-events-auto max-w-[76%] gap-1.5 rounded-full glass border border-white/15
                         px-3 text-[12px] text-haze-200 animate-fade-in active:scale-95">
        <span className={`shrink-0 ${liked ? 'text-mint' : 'text-haze-400'}`}>
          {liked ? <Heart size={12} fill="currentColor" /> : <X size={12} />}
        </span>
        <span className="min-w-0 truncate">{word} <span className="text-white">{last.name}</span></span>
        <span className="flex shrink-0 items-center gap-1 font-semibold text-white"><Undo2 size={12} />Undo</span>
      </button>
    </div>
  );
}
