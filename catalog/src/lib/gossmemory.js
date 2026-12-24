/**
 * What the goss has learned on this phone: what you open, who you turned
 * down, what you put aside to read. It stays on the phone.
 */
import { useSyncExternalStore } from 'react';
import { voiceOf } from './goss.js';

const KEY = 'tonight:goss';
const EMPTY = { voices: {}, kinds: {}, muted: [], read: [], kept: [], seenAt: 0 };
let state = EMPTY;
try { state = { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* starts fresh */ }
const subs = new Set();
const set = patch => {
  state = { ...state, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* full or private: lives until reload */ }
  subs.forEach(f => f());
};
const add = (map, k, n) => (k ? { ...map, [k]: (map[k] || 0) + n } : map);

export const gossMemory = () => state;
export const useGoss = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, gossMemory);

/** Opening is the only signal. Scrolling past a headline is not reading it. */
export const opened = b => set({
  voices: add(state.voices, voiceOf(b), 1), kinds: add(state.kinds, b.kind, 1),
  read: [...state.read.filter(l => l !== b.link), b.link].slice(-400),
});
/** Said out loud, so it counts for more than one open. */
export const more = b => set({ voices: add(state.voices, voiceOf(b), 3), muted: state.muted.filter(v => v !== voiceOf(b)) });
export const mute = (voice, on = true) => set({ muted: on ? [...new Set([...state.muted, voice])] : state.muted.filter(v => v !== voice) });
/** The whole row, because the feed will have moved on by the time you read it. */
export const keep = b => set({ kept: state.kept.some(k => k.link === b.link)
  ? state.kept.filter(k => k.link !== b.link)
  : [{ kind: b.kind, channel: b.channel, source: b.source, author: b.author, authorName: b.authorName, avatar: b.avatar,
       tv: b.tv, tone: b.tone, title: b.title, summary: b.summary, link: b.link, image: b.image, at: b.at, showName: b.showName },
     ...state.kept].slice(0, 100) });
export const sawFeed = () => set({ seenAt: Date.now() });
