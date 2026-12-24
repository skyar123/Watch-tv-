/**
 * News sources. Every one of these was fetched and confirmed to return real
 * <item> elements before it was added — see scripts/verify-sources.mjs.
 * Vulture (404) and IndieWire's TV feed (0 items) were tried and dropped.
 *
 * Queer publications are seven of thirteen sources, deliberately. One token
 * outlet would mean queer TV news only surfaces when a straight publication
 * decides it is newsworthy.
 *
 * Them and Polygon sit behind Cloudflare and intermittently 403 a datacentre
 * IP regardless of User-Agent (observed: 200 then 403 minutes later). They are
 * kept in the list and the news function reports per-source failure to the UI
 * rather than quietly returning a shorter list, so a missing outlet is always
 * visible as "unreachable" instead of looking like a slow news day.
 */
export const FEEDS = [
  { name: 'Them',          tag: 'queer', url: 'https://www.them.us/feed/rss' },
  { name: 'Autostraddle',  tag: 'queer', url: 'https://www.autostraddle.com/feed/' },
  { name: 'Xtra Magazine', tag: 'queer', url: 'https://xtramagazine.com/feed' },
  { name: 'LGBTQ Nation',  tag: 'queer', url: 'https://www.lgbtqnation.com/feed/' },
  { name: 'PinkNews',      tag: 'queer', url: 'https://www.thepinknews.com/feed/' },
  { name: 'The Advocate',  tag: 'queer', url: 'https://www.advocate.com/feeds/feed.rss' },
  { name: 'Out',           tag: 'queer', url: 'https://www.out.com/feeds/feed.rss' },
  { name: 'Variety',       tag: 'tv',    url: 'https://variety.com/v/tv/feed/' },
  { name: 'THR',           tag: 'tv',    url: 'https://www.hollywoodreporter.com/c/tv/feed/' },
  { name: 'TVLine',        tag: 'tv',    url: 'https://tvline.com/feed/' },
  { name: 'Deadline',      tag: 'tv',    url: 'https://deadline.com/v/tv/feed/' },
  { name: 'AV Club',       tag: 'tv',    url: 'https://www.avclub.com/rss' },
  { name: 'Polygon',       tag: 'tv',    url: 'https://www.polygon.com/rss/index.xml' },
];

/**
 * People and outlets on Bluesky who talk about television. Every handle was
 * looked up by its own profile first, because lookalikes are common there.
 * Free-text search was tried and dropped: "tv show" mostly finds jokes.
 */
export const VOICES = [
  { handle: 'sepinwall.bsky.social',     note: 'TV critic' },
  { handle: 'kvanaren.bsky.social',      note: 'Critic, Vulture' },
  { handle: 'thefienprint.bsky.social',  note: 'TV critic, THR' },
  { handle: 'moryan.bsky.social',        note: 'Critic and reporter' },
  { handle: 'lindaholmes.bsky.social',   note: 'NPR' },
  { handle: 'emilynussbaum.bsky.social', note: 'The New Yorker' },
  { handle: 'poniewozik.bsky.social',    note: 'Critic' },
  { handle: 'vulture.com',       note: 'Culture desk' },
  { handle: 'indiewire.com',     note: 'Film and TV' },
  { handle: 'deadline.com',      note: 'Trade press' },
  { handle: 'rollingstone.com',  note: 'Culture desk' },
  { handle: 'popbase.tv',        note: 'Pop culture' },
  { handle: 'them.us',           note: 'Queer press', tag: 'queer' },
  { handle: 'glaad.bsky.social', note: 'LGBTQ media advocacy', tag: 'queer' },
  { handle: 'wgaeast.bsky.social', note: 'Writers union' },
  { handle: 'wgawest.bsky.social', note: 'Writers union' },
  { handle: 'sagaftra.org',      note: 'Actors union' },
];

/**
 * `art` is Apple's small copy of the cover. The feeds only offer the original,
 * which is most of a megabyte for a square the size of a thumb.
 */
/** Podcasts, each fetched and seen to have recent episodes before being listed. */
export const PODCASTS = [
  { name: 'The Watch',
    art: 'Podcasts221/v4/dc/e2/fd/dce2fda2-2c80-b3ef-f9bb-661a99c26cff/mza_16528335700205920098.jpg',            url: 'https://feeds.megaphone.fm/the-watch' },
  { name: 'The Prestige TV Podcast',
    art: 'Podcasts211/v4/f1/f1/53/f1f153ed-9749-1e1f-a910-dde7b75cd9fd/mza_7521405531544729961.jpg', url: 'https://feeds.megaphone.fm/tvconcierge' },
  { name: 'Extra Hot Great',
    art: 'Podcasts221/v4/12/9f/51/129f518d-8489-aa21-a7ad-02398b19d70c/mza_14095096781772188676.jpg',      url: 'https://audioboom.com/channels/5093960.rss' },
  { name: 'Pop Culture Happy Hour',
    art: 'Podcasts211/v4/29/ca/0b/29ca0bf1-aa5b-3da8-9be0-f357793116a7/mza_16337213754400532987.jpg', mixed: true, url: 'https://feeds.npr.org/510282/podcast.xml' },
  { name: "I'm Having an Episode",
    art: 'Podcasts221/v4/2c/4e/07/2c4e0705-841f-5ad9-4a2b-7e288c6572b2/mza_35565068699842702.jpg', url: 'https://feeds.megaphone.fm/PMC4512504884' },
  { name: 'Good One',
    art: 'Podcasts211/v4/65/83/11/6583117d-b5bf-5388-7519-35497be0ac18/mza_1835171263183661935.jpeg', mixed: true, url: 'https://feeds.megaphone.fm/VMP8521265258' },
  { name: 'Lez Hang Out',
    art: 'Podcasts221/v4/78/3d/36/783d3671-7ea5-14fe-1129-708e0a4b62eb/mza_11000387548706820885.jpeg',         url: 'https://feeds.simplecast.com/WlkmdD5Q', tag: 'queer' },
  { name: 'Las Culturistas',
    art: 'Podcasts221/v4/58/65/a5/5865a529-e2f1-44b3-3fb1-a0d46db79d52/mza_11149793580802756745.jpg',      tag: 'queer', url: 'https://www.omnycontent.com/d/playlist/e73c998e-6e60-432f-8610-ae210140c5b1/f6816727-c503-47ac-a7ac-ae2700391b1e/935c500f-8bb0-436b-ba7f-ae2700391b49/podcast.rss' },
];
