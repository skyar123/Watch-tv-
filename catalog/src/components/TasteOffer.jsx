import { actions, useStore } from '../lib/store.js';

/** "This link carries a taste. Whose is it?" Nothing is written until you say. */
export default function TasteOffer({ taste, pool, onDone }) {
  const v = useStore();
  const rated = taste.l.length + taste.f.length + taste.m.length;
  const put = who => {
    const byId = new Map(pool.map(s => [s.tvmazeId, s]));
    // Two shows can sit under one id in both halves of the index; either will do.
    actions.importTaste(who, taste, byId);
    onDone(true);
  };
  const b = 'min-h-[54px] w-full rounded-2xl text-[16px] font-semibold active:scale-[.98] disabled:opacity-50';
  return (
    <div className="px-4 pb-8 pt-1">
      <p className="text-[15px] leading-relaxed text-haze-200">
        {rated} ratings{taste.w.length > 0 && ` and ${taste.w.length} show${taste.w.length === 1 ? '' : 's'} you want to watch`}, ready to teach
        the app what you like. Whose are they?
      </p>
      <div className="mt-4 grid gap-2">
        <button type="button" disabled={!pool.length} className={`${b} bg-pop text-ink-950`} onClick={() => put(['p1', 'p2'])}>
          Both of ours
        </button>
        {['p1', 'p2'].map(id => (
          <button key={id} type="button" disabled={!pool.length} className={`${b} border border-white/15`}
                  onClick={() => put([id])}>Just {v.profiles[id].name}</button>
        ))}
        <button type="button" className="tap text-[14px] text-haze-300" onClick={() => onDone(false)}>Not now</button>
      </div>
      <p className="mt-3 text-[12.5px] leading-snug text-haze-400">
        Shared ratings start you both from the same place. After that each of you is learned separately.
        Anything you have already rated here stays as it is.
      </p>
    </div>
  );
}
