import { XMLParser } from "fast-xml-parser";
import { parseDvach, parsePanorama } from "./boards";
import { safeImageUrl } from "./image-url";
import { fetchText } from "./net";
import { stripHtml } from "./text";

export interface FeedItem {
  title: string;
  url: string;
  summary: string;
  imageUrl: string | null;
  publishedAt: string;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  trimValues: true,
});

function asArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function textOf(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (typeof value === "object" && value && "#text" in value) {
    return String((value as { "#text": unknown })["#text"] ?? "");
  }
  return "";
}

function pickImage(item: Record<string, unknown>): string | null {
  const enclosure = item.enclosure as { "@_url"?: string; "@_type"?: string } | undefined;
  if (enclosure?.["@_url"] && (!enclosure["@_type"] || enclosure["@_type"].startsWith("image"))) {
    const image = safeImageUrl(enclosure["@_url"]);
    if (image) return image;
  }
  const media = item["media:content"] as
    | { "@_url"?: string }
    | { "@_url"?: string }[]
    | undefined;
  const mediaItem = Array.isArray(media) ? media[0] : media;
  const mediaImage = safeImageUrl(mediaItem?.["@_url"]);
  if (mediaImage) return mediaImage;
  const thumb = item["media:thumbnail"] as { "@_url"?: string } | undefined;
  const thumbImage = safeImageUrl(thumb?.["@_url"]);
  if (thumbImage) return thumbImage;
  const html = `${textOf(item.description)} ${textOf(item["content:encoded"])}`;
  const match = html.match(/<img[^>]+src=["']([^"']+)["']/i);
  return safeImageUrl(match?.[1] ?? null);
}

function parseDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return new Date().toISOString();
  return date.toISOString();
}

export function parseFeed(xml: string, feedUrl = ""): FeedItem[] {
  // Some sites print blank lines before the XML declaration, which the parser rejects.
  const doc = parser.parse(xml.trimStart()) as Record<string, unknown>;
  const rss = doc.rss as { channel?: { item?: unknown } } | undefined;
  const channelItems = asArray(rss?.channel?.item as Record<string, unknown> | Record<string, unknown>[]);
  const atom = doc.feed as { entry?: unknown } | undefined;
  const entries = asArray(atom?.entry as Record<string, unknown> | Record<string, unknown>[]);
  const raw = channelItems.length ? channelItems : entries;

  return raw
    .map((item) => {
      const linkValue = item.link;
      let url = "";
      if (typeof linkValue === "string") url = linkValue;
      else if (Array.isArray(linkValue)) {
        const alt = linkValue.find(
          (entry) =>
            typeof entry === "object" &&
            entry &&
            ((entry as { "@_rel"?: string })["@_rel"] === "alternate" ||
              !(entry as { "@_rel"?: string })["@_rel"]),
        ) as { "@_href"?: string } | undefined;
        url = alt?.["@_href"] || textOf(linkValue[0]);
      } else if (linkValue && typeof linkValue === "object") {
        url =
          (linkValue as { "@_href"?: string })["@_href"] || textOf(linkValue);
      }
      if (!url) url = textOf(item.guid) || textOf(item.id);
      // A link without the site name belongs to the site of the feed.
      if (url.startsWith("/") && feedUrl) url = new URL(url, feedUrl).toString();
      // Google News appends the site name to every headline and repeats it in <source>.
      const site = stripHtml(textOf(item.source));
      const raw = stripHtml(textOf(item.title));
      const title = site && raw.endsWith(` - ${site}`) ? raw.slice(0, -site.length - 3) : raw;
      const summary = stripHtml(
        textOf(item.description) ||
          textOf(item.summary) ||
          textOf(item["content:encoded"]) ||
          textOf(item.content),
      );
      return {
        title,
        url,
        summary,
        imageUrl: pickImage(item),
        publishedAt: parseDate(
          textOf(item.pubDate) ||
            textOf(item.published) ||
            textOf(item.updated) ||
            textOf(item["dc:date"]),
        ),
      };
    })
    .filter((item) => item.title && item.url.startsWith("http"));
}

export async function loadFeed(url: string, timeoutMs = 6000): Promise<FeedItem[]> {
  const result = await fetchText(url, {
    timeoutMs,
    accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
    // Some feeds carry whole articles; a cut-off file cannot be read at all.
    maxBytes: 3_000_000,
  });
  if (result.status >= 400) {
    throw new Error(`Лента ответила ${result.status}`);
  }
  const items = /\/\/panorama\.pub\/?$/.test(url)
    ? parsePanorama(result.text)
    : /2ch\.[a-z]+\/\w+\/catalog\.json$/.test(url)
      ? parseDvach(result.text)
      : parseFeed(result.text, result.url);
  if (!items.length) throw new Error("В ленте нет материалов");
  return items;
}
