import { safeImageUrl } from "./image-url";
import type { FeedItem } from "./rss";
import { clip, stripHtml } from "./text";

/** Two sites without a usable feed: panorama.pub (read from its front page) and the 2ch /mu/ catalog. */

export function parsePanorama(html: string): FeedItem[] {
  const seen = new Set<string>();
  // The front page has large tiles (picture in an attribute) and a list (picture in <img>).
  const found = [...html.matchAll(/<a href="(\/news\/[a-z0-9-]+)"([^>]*)>([\s\S]*?)<\/a>/g)].flatMap((match) => {
    const url = `https://panorama.pub${match[1]}`;
    // Comment counters are small grey blocks before or after the headline.
    const title = stripHtml(match[3].replace(/<div class="[^"]*\btext-xs\b[^"]*">(?:\s*<div>[\s\S]*?<\/div>)*\s*<\/div>/g, " "));
    const image = safeImageUrl(
      match[2].match(/data-bg-image-jpeg="([^"]+)"/)?.[1] || match[3].match(/<img[^>]*\ssrc="([^"]+)"/)?.[1],
    );
    if (!title || !image || seen.has(url)) return [];
    seen.add(url);
    // The front page gives no dates: a story is dated by when the app first saw it.
    return [{ title, url, summary: "", imageUrl: image, publishedAt: new Date().toISOString() }];
  });
  return found.slice(0, 15);
}

/** Anonymous board: thread titles with swearing, slurs or adult words are dropped. */
const DIRTY =
  /ху[йяеё]|пизд|\bеб|[^а-яё]еб[аеоулн]|заеб|уеб|наеб|бля|сука|суки|мудак|пидор|пидар|гандон|долбо|шлюх|порн|хентай|сиськ|член[^а-я]|жоп|дроч|нигг|ниггер|fuck|shit|cock|dick|porn|hentai|nigg|fag|18\+/i;

const MAX_AGE_DAYS = 14;

type Thread = {
  num?: string | number;
  subject?: string;
  comment?: string;
  posts_count?: number;
  timestamp?: number;
  sticky?: number | string;
};

export function parseDvach(json: string, now = Date.now()): FeedItem[] {
  const threads = (JSON.parse(json) as { threads?: Thread[] }).threads || [];
  return threads
    .filter((thread) => !Number(thread.sticky) && (thread.posts_count || 0) >= 15)
    .filter((thread) => now / 1000 - (thread.timestamp || 0) < MAX_AGE_DAYS * 86400)
    .flatMap((thread) => {
      const title = stripHtml(thread.subject || "");
      const summary = clip(stripHtml(thread.comment || ""), 300);
      if (title.length < 6 || DIRTY.test(` ${title} `) || DIRTY.test(` ${summary} `)) return [];
      return [
        {
          title,
          url: `https://2ch.hk/mu/res/${thread.num}.html`,
          summary,
          // Board pictures are unmoderated, so none are shown.
          imageUrl: null,
          publishedAt: new Date((thread.timestamp || 0) * 1000).toISOString(),
        },
      ];
    });
}
