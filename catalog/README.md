# Tonight

A personal TV catalog for deciding what to watch. One user, one phone,
installable on an iPhone home screen.

Netflix, Hulu and Prime are all good at showing you things and bad at helping
you choose. This is only the choosing part.

![The feed](shots/01-feed.png)

## What it answers

| Question | How |
|---|---|
| **Where can I actually watch it?** | Provider logos filtered to the services you pay for. Only `flatrate` counts — buy and rent are listed separately, never as "you can watch this". |
| **Is it finished?** | Running / Ended / Cancelled, with a warning when a stopped show probably does not resolve. See [the caveats](docs/DATA-SOURCES.md#2-nothing-knows-whether-a-show-ends-on-a-cliffhanger). |
| **How long is this?** | Total hours from summed per-episode runtimes. "62 hours" beats "5 seasons". |
| **Does it get good, and when?** | Per-season sparklines from per-episode ratings: *"Season 1 starts slow and clicks at episode 5"*, with the arithmetic behind it. |
| **Where am I in it?** | Episode tracker, next episode, next air date. Stored on the phone. |
| **What leaves soon?** | Provider sets are recorded and diffed, client-side on every lookup and nightly on the server. |
| **What tonight?** | Choose between two posters a few times and get one answer, with the reason, the catch, the trailer, reviews and where it is. Under it, seven moods, each a predicate over real fields, each pick stating the reason it was picked. |
| **What next?** | Recommendations that name the show they came from. Never a bare score. |
| **Is it OK for a kid?** | Judged on content, not the certificate — and it says "not checked" when nobody has checked. |
| **Queer and disability representation** | First-class tags with a note on why each show qualifies. Hand-written, because no API can tell you whether a character matters to the plot. |
| **What is happening?** | 13 news feeds merged; seven are queer publications. |
| **Never show me this again** | One tap, gone from every list. |
| **Who is watching?** | Two people share one link. Each has their own services, saves, progress, hidden shows and learned taste, plus a Together mode for deciding as a pair. |

## Screens

| Feed | Detail | Tonight | Together |
|---|---|---|---|
| ![](shots/01-feed.png) | ![](shots/04-detail-decisions.png) | ![](shots/06b-tonight-queer.png) | ![](shots/10-together.png) |

| News | Search | Profiles & sync | Taste |
|---|---|---|---|
| ![](shots/09-news.png) | ![](shots/08-search.png) | ![](shots/11-settings-profiles.png) | ![](shots/12-settings-taste.png) |

| Grid | News about your shows |
|---|---|
| ![](shots/17-grid.png) | ![](shots/18-news-your-shows.png) |

The feed is the good way to decide and a slow way to look, so there is a 2-up
grid behind the toggle in the header: six shows a screen instead of one, quick
save and hide on each tile, and tapping one drops you into the feed on that
show. It costs nothing to scroll, because a tile needs only the poster that is
already in the baked catalogue row, while a feed card needs a backdrop and a
trailer.

## Two people, one link

Skylar and Anja each get their own space. **Together** is not a third person:
it keeps its own list, but reads both of you for filtering — services are the
union, because you watch on one screen and either subscription works, and
anything either of you has hidden stays hidden.

### How it decides

Three things, each measured, and each checked against ratings it had not seen.

1. **A map of television** (`src/lib/brain.js`). 28,732 shows placed by who loves what together, from 1.5 million
   ratings, plus what the synopsis means. It finds your part of television. On 180 viewers it was not built from,
   one hidden favourite each, the ranker puts it in the top 50 for 27% of them. Without the map that was 13%.
2. **What a show is like** (`src/lib/tags.js`). 25 plain tags: warm, cynical, a lone genius, case of the week. Each
   rating (loved, fine, meh) relearns a weight for every one. This is what orders shows *inside* your
   neighbourhood, which the map cannot do.
3. **Tonight** (`src/lib/decide.js`). Each either/or updates every show on a shortlist of 60, because picking one
   says something about everything like it. Seven taps at most.

**The rating round** (`src/lib/learn.js`) asks about shows you have probably seen and it is unsure of, guesses before
you answer, and keeps score. "What it knows" lists every weight, what it rests on, and buttons to overrule it.

**A private taste link.** `/#taste=...` carries ratings into a phone. The part after `#` is never sent to a server
and nothing personal is in this repository. Once loaded, household sync then keeps a copy in this site's own storage, behind the household code. Settings, Import takes a taste file too.

**YouTube.** Trailers, spoiler-light reviews and new trailers from 18 channels work with no key. Set
`YOUTUBE_API_KEY` on the site and the new trailers come from the official API instead.

Rebuilding the data: [scripts/brain](scripts/brain/README.md).

The feed is ordered by all of that and by a label model learned from what each person does,
over the features the data actually has: genre, runtime band, era, network,
status, language, and the hand-checked representation tags.

Each feature is scored by how much more often you pick it than television
offers it, against how often you reject it:

```
log( P(feature | you kept it) / P(feature | you rejected it) )
```

Both sides are smoothed toward the catalogue's own base rate rather than
toward a flat constant, which is what makes it work on a profile that has
likes and no hides yet. With nothing rejected, the denominator is simply how
common the feature is across 81,249 shows, so the score reads "you pick this
twenty times more often than television offers it". As hides arrive they wash
the prior out and it becomes a straight contrastive ratio. Nothing branches
between the two, and a feature that turns up equally on both sides scores
zero and says so.

Picking one AMC show out of six is therefore a louder signal than picking four
dramas out of six, because AMC is 0.07% of the catalogue and drama is 31% of
it. A single sighting is still capped: one obscure network is a hint, not a
personality.

Every weight traces back to the shows that produced it:

> *queer stories and sports, like Heartstopper and Ted Lasso*
>
> *You both like on HBO and comedy.*

Below a handful of signals it labels itself as guessing.

**Together** ranks for two people at once against the worst of the two scores,
not the sum, because a show one of you actively dislikes makes for a bad
evening. A shared taste has to be for something more specific than a third of
television and has to have come up at least twice for each of you, so "you
both like in English" and "you both like Apple TV, on the strength of one show
each" cannot be the answer.

**Sync** between two phones is a household code plus a Netlify Blobs document,
merged per key with tombstones so a save made offline on one phone is not
lost. The code is obscurity, not security, and Settings says so in those
words.

## Trailers with no API key

Every card autoplays a trailer whether or not TMDB is configured.
`/api/trailer` tries TMDB, then falls back to a scored YouTube search —
12 of 13 test shows resolved the correct official trailer and the 13th
correctly refused rather than guessing. A searched match is labelled as one.
See [the caveats](docs/DATA-SOURCES.md#trailers-without-a-key).

## The rule this is built on

**Verify before you claim.** Every endpoint was called and printed before
anything was built on it. Three planned features had to change because the data
does not exist, and one turned out better than planned. That is all written
down in **[docs/DATA-SOURCES.md](docs/DATA-SOURCES.md)**.

The corollary is that the app never renders a confident blank. If a trailer,
a provider list, a content check or an ending is unknown, it says which, and
why.

## Running it

```bash
cd catalog
npm install
npm run dev              # http://localhost:5173
```

Works with no keys at all — TVmaze needs none, and it carries episodes,
ratings, air dates and 4K backdrops. TMDB adds trailers, watch providers and
the Cancelled status.

```bash
npm run verify           # call every source, print real rows
npm run verify:tmdb      # same, including TMDB (needs TMDB_API_KEY)
npm run build
npm run shots            # drive it in an iPhone viewport, capture screenshots
npm test                 # curated ids, service worker, trailers, interactions
node scripts/test-sw.mjs         # the service worker's four caching rules
node scripts/test-trailer.mjs    # trailer resolution against live YouTube
node scripts/test-taste.mjs      # the model distinguishes, and never reads a like as a dislike
node scripts/test-together.mjs   # Together finds real overlap, or admits there is none
node scripts/check-curated.mjs   # every hand-written note points at the right show
node scripts/diagnose-taste.mjs  # not a test: prints what the model believes, for two people
```

## Deploying to Netlify

This repo also hosts a separate app at its root, so set the **base directory**
rather than adding a root config:

1. New site from this repo.
2. **Base directory:** `catalog` — Netlify then reads `catalog/netlify.toml`,
   which sets the build command, publish dir and functions dir.
3. **Environment variables:** `TMDB_API_KEY` (optional but wanted).
4. Deploy.

The nightly `availability-snapshot` function is scheduled in `netlify.toml` and
no-ops safely without a key.

## How it is put together

```
catalog/
  netlify/functions/
    trailer.js                TMDB first, scored YouTube search as fallback
    household.js              sync between the two phones
    tmdb.js                   TMDB proxy — key stays server-side, named ops only
    news.js                   merges 13 RSS feeds, reports per-source failures
    availability-snapshot.js  nightly provider diff → "leaving soon"
  src/
    lib/
      api.js        one fetch wrapper; every response carries its age
      tvmaze.js     the backbone, no key
      tmdb.js       optional; degrades to {available:false} rather than throwing
      derive.js     hours, season stats, turning points, cliffhanger risk
      moods.js      each mood is a predicate that returns its own reason
      recommend.js  explainable similarity; no bare scores
      kidsafe.js    content-based verdict with an explicit "not checked"
      providers.js  service matching, with aliases so nothing is wrongly hidden
      store.js      profiles, localStorage, exportable
    data/
      curated.js    hand-checked endings, content and representation
      feeds.js      the news sources, each one verified
  scripts/
    verify-sources.mjs  call everything, print real rows, name missing fields
    check-curated.mjs   prove every annotation points at the show it names
    prove-diff.mjs      prove a data rewrite changed only what it declared
    shots.mjs           iPhone viewport screenshots + tap-target/zoom checks
    test-sw.mjs         service worker caching rules
```

### The service worker

Two caches, two deliberately different strategies:

- **Assets — cache-first.** Safe *only* because Vite content-hashes every
  filename, so a cached copy can never be the wrong copy.
- **API — network-first**, 3.5s timeout, cache as fallback, hard 3-day expiry.
  Not stale-while-revalidate. A stale-first API cache with no expiry pins the
  app to old data and makes every refresh button a lie.

Every cached response is stamped with `x-sw-cached-at`, so the UI can always say
*"cached 2h ago"* instead of quietly pretending to be live. A 5xx carrying a
real message is passed through rather than replaced with a synthetic "offline" —
that bug hid the app's own "TMDB key not set" behind a generic network error.

### iPhone specifics

- Inputs are **16px** on touch. Anything smaller and Safari zooms on focus and
  never zooms back. Asserted in `scripts/shots.mjs`.
- `viewport-fit=cover` plus `env(safe-area-inset-*)` throughout.
- **44pt minimum** tap targets, asserted in the screenshot run (currently 0
  violations).
- Primary navigation is a **bottom bar**. A 390pt screen cannot hold a wordmark,
  a search field and four icons in one row.
- Layout switches on **`@media (pointer: coarse)`**, not width. A phone in
  landscape is 844px across and still has no cursor.
- Detail views are **bottom sheets** with a grab handle and drag-to-dismiss,
  scrolling inside the sheet with `overscroll-behavior: contain` so the page
  behind does not rubber-band. A downward drag only dismisses from the top of
  the scroll, or scrolling up would throw the sheet away.

### The feed

**For you.** The feed is up to 150 shows, not the catalogue in order (`src/lib/foryou.js`):
only services you pay for, already out, well liked or hand picked, and spread out
so similar shows do not run together. It opens on both of you. Rating a card
re-orders what comes later and never what is on screen. The grid still holds everything.

**Saved** shows leave the feed and the grid, and wait in Mine on one of a dozen
shelves (`src/lib/shelves.js`): Warm and funny, Heavy drama, Hospital shows.

**Opening quickly.** The next 14 cards are kept on the phone (`src/lib/deck.js`), so
a return visit shows one at once while the catalogue loads. One YouTube player
serves the whole feed (`TrailerLayer.jsx`).

**Hand picks.** `scripts/brain/picks.txt` has a line and a strength for 173 shows,
baked by `picks.mjs`. The strength is only a nudge: larger values made held-out
viewers' results worse, which `eval-brain.mjs --picks a,b,c` will show you.

**Where a show is** is worked out from who made it ("On Netflix") or where its
channel usually streams ("Usually on Hulu"). A `TMDB_API_KEY` replaces that with live listings.


Full-screen scroll-snap (`y mandatory` + `scroll-snap-stop: always`, verified to
land exactly on card boundaries). The active card is computed from the scroll
offset rather than observed, because scroll-snap makes the index exact
arithmetic; only that card mounts a trailer and leaving it destroys the player,
so a long scroll never leaves a stack of decoding videos behind.

Swiping a card sideways while the feed scrolls vertically needs an axis lock,
and the lock has to have a margin. Deciding by `|dx| > |dy|` makes (10, 9) a
swipe and (9, 10) a scroll, and those are the same flick: an axis has to win by
a margin, anything in the wedge between the two cones stays undecided, and a
gesture that never resolves goes to the browser. `scripts/test-swipe.mjs` sweeps
0 to 90 degrees and asserts the boundary is a single clean crossing, because a
lock decided by pixel luck gives a scattered pattern and scattered is what
finicky feels like in the hand.

Trailers are YouTube IFrame embeds because TMDB gives YouTube keys and YouTube's
terms require their player. `mute=1` and `playsinline=1` are requirements, not
style: iOS permits inline autoplay only when muted. Tap the speaker to unmute.
The backdrop always renders underneath, so a slow, blocked or missing embed
degrades to a still rather than a black box.

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB.
Streaming availability is provided by JustWatch through TMDB.
Episode data, ratings and artwork from TVmaze.
