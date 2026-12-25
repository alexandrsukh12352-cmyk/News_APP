import { fetchText } from "./net";
import { safeImageUrl } from "./image-url";
import { htmlToText, stripHtml } from "./text";

/**
 * Vladivostok events from www.vl.ru/afisha.
 * robots.txt closes "?page=", search and purchase pages, so only day and category pages are read.
 * Each shows up to about 40 events; together they cover the whole list.
 */
const ROOT = "https://www.vl.ru/afisha/vladivostok";

/** Category slug on VL.ru -> our section. */
const CATEGORIES: Record<string, string> = {
  concert: "music",
  theatre: "theatre",
  exhibition: "exhibition",
  "city-event": "cityevent",
  child: "kids",
  newyearkids: "kids",
  standup: "standup",
  party: "party",
  tours: "tour",
  masterclasses: "workshop",
  education: "lecture",
  quest: "games",
  extreme: "sport",
  gastroli: "theatre",
};

export type VlItem = {
  id: string;
  title: string;
  sub: string;
  venue: string;
  address: string;
  image: string | null;
  url: string;
  /** YYYY-MM-DD */
  start: string;
  end: string;
  /** HH:MM of the nearest session, empty for events that simply run between two dates */
  time: string;
  moreSessions: number;
};

const FAIR = /ярмарк|базар|маркет|гаражн/i;

export function parseVlEvents(html: string): VlItem[] {
  const items: VlItem[] = [];
  for (const block of html.split(/<li class="event-list__item\b(?!_)/).slice(1)) {
    const id = block.match(/\/event\/(\d+)/)?.[1];
    const data = readEvent(block);
    if (!id || !data?.name || !data.startDate) continue;
    const date = stripHtml(block.match(/event-list__item-date[^>]*>([\s\S]*?)<\/div>/)?.[1] || "");
    const clock = date.match(/(\d{1,2}):(\d{2})/);
    const title = stripHtml(data.name);
    const slug = block.match(/by-category-([\w-]+)/)?.[1] || "";
    items.push({
      id,
      title,
      sub: FAIR.test(title) ? "fair" : CATEGORIES[slug] || "other",
      venue: stripHtml(data.location?.name || "") || "Место не указано",
      address: stripHtml(data.location?.address || "").replace(/,?\s*Владивосток, Россия$/, ""),
      image: safeImageUrl(data.image?.replace(/_big$/, "_217x295")),
      url: `${ROOT}/event/${id}`,
      start: data.startDate.slice(0, 10),
      end: (data.endDate || data.startDate).slice(0, 10),
      time: clock ? `${clock[1].padStart(2, "0")}:${clock[2]}` : "",
      moreSessions: Number(date.match(/ещ?[её] (\d+)/)?.[1] || 0),
    });
  }
  return items;
}

type LdEvent = {
  name?: string;
  startDate?: string;
  endDate?: string;
  image?: string;
  location?: { name?: string; address?: string };
};

function readEvent(block: string): LdEvent | null {
  const raw = block.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  if (!raw) return null;
  try {
    return JSON.parse(raw) as LdEvent;
  } catch {
    return null;
  }
}

export type VlFilm = { id: string; title: string; time: string; cinema: string; image: string | null; url: string };

/** The front page lists films on today with the nearest session. Full schedules stay on kino.vl.ru. */
export function parseVlFilms(html: string): VlFilm[] {
  return html
    .split(/<li class="kino-films__item"/)
    .slice(1)
    .flatMap((block) => {
      const url = block.match(/href="(https:\/\/kino\.vl\.ru\/films\/([^/"]+)\/[^"]*)"/);
      const part = (name: string) =>
        stripHtml(block.match(new RegExp(`kino-films__item-${name}"[^>]*>([\\s\\S]*?)</span>`))?.[1] || "");
      const title = part("title");
      if (!url || !title) return [];
      const image = safeImageUrl(block.match(/<img[^>]*\ssrc="([^"]+)"/)?.[1]);
      return [{ id: url[2], title, time: part("time"), cinema: part("place"), image, url: url[1] }];
    });
}

/** When the event can be visited inside the period, or null if it cannot. */
export function vlSlot(
  item: VlItem,
  range: { from: string; to: string },
  pageDay = "",
): { when: string; startsAt: string } | null {
  const short = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;
  const day = pageDay || item.start;
  if (item.time && day >= range.from && day <= range.to) {
    return {
      when: range.from === range.to ? item.time : `${short(day)}, ${item.time}`,
      startsAt: `${day}T${item.time}`,
    };
  }
  if (item.start > range.to || item.end < range.from) return null;
  if (item.time && !item.moreSessions) return null;
  const from = item.start > range.from ? item.start : range.from;
  return { when: item.time ? `сеансы до ${short(item.end)}` : `до ${short(item.end)}`, startsAt: from };
}

export type VlDetails = { price: string; free: boolean; summary: string; sessions: string[] };

export function parseVlDetails(html: string): VlDetails {
  const price = stripHtml(
    html.match(/event-header__price-and-conditions[^>]*>([\s\S]*?)<\/div>/)?.[1] || "",
  ).replace(/^Стоимость билетов:\s*/i, "");
  const body = html.match(/id="event-description"[^>]*>([\s\S]*?)<\/div>\s*(?:<button|<\/div>)/)?.[1] || "";
  const sessions = html
    .split(/<div class="info-program__item"/)
    .slice(1)
    .map((block) => {
      const part = (name: string) =>
        stripHtml(block.match(new RegExp(`info-program__item-${name}"[^>]*>([\\s\\S]*?)</div>`))?.[1] || "");
      return `${part("date")} ${part("time")}`.trim();
    })
    .filter(Boolean);
  return { price, free: /бесплатно|свободный/i.test(price), summary: htmlToText(body), sessions: [...new Set(sessions)].slice(0, 12) };
}

async function page(path: string): Promise<string> {
  const result = await fetchText(`${ROOT}${path}`, { timeoutMs: 18_000, accept: "text/html" });
  if (result.status >= 400) throw new Error("vl");
  return result.text;
}

export async function loadVlDetails(id: string): Promise<VlDetails> {
  return parseVlDetails(await page(`/event/${id}`));
}

/** Day pages come first: they give the exact time for that day. Returns how many pages failed. */
export async function loadVlPages(
  days: string[],
  onItems: (items: VlItem[], pageDay: string) => void,
  onFilms: (films: VlFilm[]) => void,
): Promise<{ failed: number; total: number }> {
  const queue: (() => Promise<void>)[] = [
    ...days.map((day) => async () => onItems(parseVlEvents(await page(`/events/by-date-${day}`)), day)),
    async () => {
      const html = await page("");
      onFilms(parseVlFilms(html));
      onItems(parseVlEvents(html), "");
    },
    ...Object.keys(CATEGORIES).map(
      (slug) => async () => onItems(parseVlEvents(await page(`/events/by-category-${slug}`)), ""),
    ),
  ];
  const total = queue.length;
  let failed = 0;
  async function worker() {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try {
        await job();
      } catch {
        failed += 1;
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  if (failed === total) throw new Error("vl");
  return { failed, total };
}
