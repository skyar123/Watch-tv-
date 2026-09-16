/**
 * The billed lead of a show, from TVmaze's own cast order and gender field.
 *
 * Loaded as a side file rather than baked into the catalogue rows because it
 * covers the top 20,000 shows by popularity and not all 81,249: one request per
 * show is a bounded thing to ask of an API that gives this away for free, and
 * the bound falls on shows nobody was going to scroll to. Anything outside it
 * reports as not checked, which is what every other unknown in this app does.
 */
let CAST = null;

export async function loadCast(url = '/cast.json') {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const doc = await res.json();
    CAST = doc.cast || {};
    return { ok: true, count: Object.keys(CAST).length, checked: doc.checked };
  } catch (e) {
    CAST = CAST || {};
    return { ok: false, count: 0, reason: e.message };
  }
}

/** For scripts and tests, which read the file from disk. */
export function useCast(map) { CAST = map || {}; }

/**
 * @returns {{name, gender, women, knownGenders, self, voice}|null} null when
 * this show was outside the bounded pass, which is "not checked" and not "no".
 */
export function leadOf(tvmazeId) {
  const r = CAST?.[tvmazeId];
  if (!r) return null;
  return {
    name: r.l,
    gender: r.g || null,
    women: r.f ?? 0,
    knownGenders: r.k ?? 0,
    self: Boolean(r.s),
    voice: Boolean(r.v),
  };
}

export const castLoaded = () => CAST !== null && Object.keys(CAST).length > 0;
export const castSize = () => (CAST ? Object.keys(CAST).length : 0);
