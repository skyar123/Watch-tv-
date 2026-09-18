/**
 * Serve the rolling catalogue delta to the app.
 *
 * Separate from the job that builds it because a scheduled function has no
 * public URL. The client asks for this once on load, after the baked index,
 * and merges it over the top: changed shows replace their baked row, new shows
 * are appended, and shows TVmaze deleted are dropped.
 *
 * It answers with an empty delta rather than an error when nothing has been
 * collected yet, because "the app is exactly as fresh as its last build" is a
 * true and unremarkable state, not a failure.
 */
import { getStore } from '@netlify/blobs';

export default async () => {
  try {
    const store = getStore({ name: 'catalogue', consistency: 'strong' });
    const doc = (await store.get('delta-v1', { type: 'json' })) || null;
    if (!doc) {
      return Response.json(
        { version: 1, updatedAt: null, count: 0, shows: [],
          note: 'No delta collected yet. The baked index is the whole story.' },
        { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=900' } });
    }
    const shows = Object.values(doc.shows || {}).map(({ _at, ...row }) => row);
    return Response.json(
      { version: 1, updatedAt: doc.updatedAt, count: shows.length, shows,
        lastRun: (doc.runs || []).slice(-1)[0] || null },
      { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=900' } });
  } catch (e) {
    return Response.json({ version: 1, count: 0, shows: [], error: e.message },
                         { status: 200 });
  }
};
