/**
 * The household code, carried in the link.
 *
 * "We will both use this link" was the requirement, and the app did not honour
 * it: the code lived in Settings on one phone and had to be read aloud and
 * typed into the other. Anything that needs two people to co-ordinate by voice
 * is not one link.
 *
 * So the code travels in the URL. Opening `…/?h=abc123` joins that household,
 * and the parameter is stripped from the address bar immediately afterwards so
 * a screenshot or a back button does not leave it lying around, and so the URL
 * the second person sees is the same clean one.
 *
 * The code is a shared secret and nothing more. It is not a password and it
 * guards nothing but a list of show ids, which is exactly why it can be handled
 * this casually. The Settings copy says so rather than implying otherwise.
 */
import { getRaw, actions } from './store.js';

export const PARAM = 'h';

/** The shareable link for this household, or the plain app link if there is none. */
export function shareLink(code = getRaw().household) {
  const base = `${location.origin}${location.pathname}`;
  return code ? `${base}?${PARAM}=${encodeURIComponent(code)}` : base;
}

/**
 * Join a household named in the URL, then clean the URL up.
 * @returns {string|null} the code that was adopted, if any
 */
export function adoptFromUrl() {
  let code = null;
  try {
    const url = new URL(location.href);
    const found = (url.searchParams.get(PARAM) || '').trim().toLowerCase().slice(0, 24);
    if (found) {
      const current = getRaw().household;
      // Joining a DIFFERENT household than the one this phone is already in is
      // a real decision, not a link click, so it is left to Settings.
      if (!current) { actions.setHousehold(found); code = found; }
      else if (current === found) code = current;
      url.searchParams.delete(PARAM);
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  } catch { /* a malformed URL is not worth crashing the app over */ }
  return code;
}
