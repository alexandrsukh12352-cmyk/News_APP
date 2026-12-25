import { CITY, SPONTANNO_SUBS } from "./event-tree";
import { applyEventFilters } from "./event-filter";
import { safeImageUrl } from "./image-url";
import { outboundFetch } from "./net";
import { stripHtml } from "./text";
import { loadVlPages, vlSlot, type VlFilm, type VlItem } from "./vl-afisha";

export { applyEventFilters };

export type DayEvent = {
  id: string;
  title: string;
  when: string;
  startsAt: string | null;
  venue: string;
  address: string;
  lat: number | null;
  lon: number | null;
  price: string;
  free: boolean;
  summary: string;
  worth: string;
  url: string;
  source: string;
  lane: string;
  group: string;
  sub: string;
  kind: "event" | "meeting" | "place";
  image?: string | null;
};

export type EventPeriod = "today" | "tomorrow" | "weekend" | "week";

export type EventQuery = {
  when: EventPeriod;
  lane?: string;
  group?: string;
  sub?: string;
  freeOnly?: boolean;
  query?: string;
};

const cache = new Map<string, { at: number; events: DayEvent[]; note: string }>();

export type EventSnapshot = {
  events: DayEvent[];
  note: string;
  done: boolean;
};

export async function loadEvents(
  query: EventQuery,
  onUpdate?: (snapshot: EventSnapshot) => void,
): Promise<{ events: DayEvent[]; note: string }> {
  const city = CITY;
  const range = localRange(city.utc, query.when);
  const key = `${range.from}|${range.to}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.note ? 2 : 20) * 60_000) {
    const events = applyEventFilters(hit.events, query);
    onUpdate?.({ events, note: hit.note, done: true });
    return { events, note: hit.note };
  }

  const notes: string[] = [];
  const events: DayEvent[] = [];
  const spontanno = [...SPONTANNO_SUBS];
  let published = 0;
  const publish = (done: boolean) => {
    // Each snapshot carries the whole list, so a big city must not send one per page.
    if (!done && Date.now() - published < 700) return [];
    published = Date.now();
    const ready = sortEvents(shareCoordinates(dedupeEvents(events)), localNow(city.utc));
    onUpdate?.({ events: applyEventFilters(ready, query), note: notes.join(" "), done });
    return ready;
  };

  const jobs: Array<Promise<void>> = [];

  jobs.push(
    loadSpontanno(city.name, query, spontanno, (batch) => {
      events.push(...batch);
      publish(false);
    })
      .then((result) => {
        if (result.partial) notes.push("Показана часть событий: их очень много. Уточните день или категорию.");
        if (result.failed) notes.push("Часть афиши не загрузилась. Обновите список чуть позже.");
        publish(false);
      })
      .catch(() => {
        notes.push("Афиша СПОНТАННО сейчас не ответила.");
        publish(false);
      }),
  );

  // Meetings are published by weekday, so they fit a single day only.
  const singleDay = query.when === "today" || query.when === "tomorrow" ? query.when : null;
  if (singleDay) jobs.push(
    loadMeetings(city, singleDay)
      .then((rows) => {
        events.push(...rows);
        publish(false);
      })
      .catch(() => {
        notes.push("Расписание собраний сейчас не ответило.");
        publish(false);
      }),
  );

  jobs.push(
    loadPlaces(city, ["nightclub", "basketball", "football"])
      .then((rows) => {
        events.push(...rows);
        publish(false);
      })
      .catch(() => {
        notes.push("Площадки OpenStreetMap сейчас не ответили.");
        publish(false);
      }),
  );

  jobs.push(
    loadKassir(query)
      .then((rows) => {
        events.push(...rows);
        publish(false);
      })
      .catch(() => {
        notes.push("Афиша Kassir сейчас не ответила.");
        publish(false);
      }),
  );

  const today = localRange(city.utc, "today").from;
  jobs.push(
    loadVlPages(
      // More day pages add little: the category pages already list what is ahead.
      range.from === range.to ? [range.from] : [range.from, nextDay(range.from)],
      (items, pageDay) => {
        events.push(...items.flatMap((item) => fromVl(item, range, pageDay) ?? []));
        publish(false);
      },
      (films) => {
        if (today >= range.from && today <= range.to) events.push(...films.map((film) => fromVlFilm(film, today)));
      },
    )
      .then(({ failed }) => {
        if (failed) notes.push("Часть разделов VL.ru не загрузилась.");
      })
      .catch(() => {
        notes.push("Афиша VL.ru сейчас не ответила.");
      }),
  );

  await Promise.all(jobs);

  const ready = publish(true);
  const note = notes.join(" ");
  cache.set(key, { at: Date.now(), events: ready, note });
  return { events: applyEventFilters(ready, query), note };
}

const SPONTANNO_BUDGET_MS = 25_000;

async function loadSpontanno(
  cityName: string,
  query: EventQuery,
  categories: string[],
  onBatch?: (batch: DayEvent[]) => void,
): Promise<{ events: DayEvent[]; partial: boolean; failed: boolean }> {
  const events: DayEvent[] = [];
  const pending = [...categories];
  const started = Date.now();
  let partial = false;
  let failed = 0;

  async function loadPage(category: string, cursor?: string) {
    const args = { city: cityName, when: query.when, limit: 20, categories: [category], ...(cursor ? { cursor } : {}) };
    try {
      return await callSpontanno("search_events", args);
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return callSpontanno("search_events", args);
    }
  }

  async function worker() {
    for (let category = pending.shift(); category; category = pending.shift()) {
      let cursor: string | undefined;
      try {
        for (let page = 0; page < 15; page += 1) {
          if (Date.now() - started > SPONTANNO_BUDGET_MS) {
            partial = true;
            return;
          }
          const payload = await loadPage(category, cursor);
          const batch = (Array.isArray(payload.events) ? payload.events : []).map((item) =>
            fromSpontanno(item as Record<string, unknown>, query.when),
          );
          events.push(...batch);
          if (batch.length) onBatch?.(batch);
          cursor = typeof payload.next_cursor === "string" ? payload.next_cursor : undefined;
          if (!cursor || batch.length === 0) break;
          if (page === 14) partial = true;
        }
      } catch {
        // One category failing must not drop the others.
        failed += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: 6 }, worker));
  if (failed && !events.length) throw new Error("spontanno");
  return { events, partial, failed: failed > 0 };
}

async function callSpontanno(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await outboundFetch("https://spontanno.space/mcp", {
    method: "POST",
    timeoutMs: 20000,
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  if (!response.ok) throw new Error("spontanno");
  const text = await response.text();
  const jsonLine = text
    .split("\n")
    .map((line) => line.replace(/^data:\s*/, "").trim())
    .find((line) => line.startsWith("{"));
  const body = JSON.parse(jsonLine || text) as {
    result?: { structuredContent?: Record<string, unknown>; isError?: boolean };
  };
  if (!body.result?.structuredContent || body.result.isError) throw new Error("spontanno");
  return body.result.structuredContent;
}

function fromSpontanno(item: Record<string, unknown>, period: EventPeriod): DayEvent {
  const categories = Array.isArray(item.categories) ? item.categories : [];
  const first = categories[0] as { slug?: string; name?: string } | undefined;
  const sub = first?.slug || "other";
  const place = placeOf(sub);
  const venue = (item.venue || {}) as { name?: string; address?: string | null; lat?: number; lon?: number };
  const price = (item.price || {}) as { free?: boolean; text?: string; from?: number };
  const free = Boolean(price.free);
  return {
    id: `sp-${String(item.id || item.title)}`,
    title: String(item.title || "Событие"),
    // "25 дек, 19:00": the date is noise when a single day is chosen.
    when: String(item.when || "время не указано").replace(period === "today" || period === "tomorrow" ? /^(?:\d+ [а-я]+|сегодня|завтра), /i : "", ""),
    startsAt:
      typeof item.starts_at === "string" ? (item.all_day ? item.starts_at.slice(0, 10) : item.starts_at) : null,
    venue: venue.name || "Место не указано",
    address: venue.address || "",
    lat: typeof venue.lat === "number" ? venue.lat : null,
    lon: typeof venue.lon === "number" ? venue.lon : null,
    price: price.text || (free ? "Бесплатно" : "Цена не указана"),
    free,
    summary: stripHtml(String(item.teaser || first?.name || "")),
    image: safeImageUrl(typeof item.image === "string" ? item.image : null),
    worth: worthText(free, price.text, false),
    url: String(item.url || "https://spontanno.space"),
    source: "СПОНТАННО",
    lane: place.lane,
    group: place.group,
    sub,
    kind: "event",
  };
}

async function loadMeetings(city: { lat: number; lon: number; utc: number }, when: "today" | "tomorrow"): Promise<DayEvent[]> {
  const day = weekday(city, when);
  const url = new URL("https://reachout.kurtrasmussen.com/api/v1/meetings/near");
  url.searchParams.set("lat", String(city.lat));
  url.searchParams.set("lng", String(city.lon));
  url.searchParams.set("radius_km", "30");
  url.searchParams.set("fellowship", "NA");
  url.searchParams.set("day", String(day));
  url.searchParams.set("limit", "200");
  const response = await outboundFetch(url.toString(), { timeoutMs: 18000, headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("reachout");
  const body = (await response.json()) as { data?: Array<Record<string, unknown>> };
  return (body.data || []).map((meeting) => {
    const time = String(meeting.time || "");
    const end = meeting.end_time && meeting.end_time !== meeting.time ? `–${meeting.end_time}` : "";
    return {
      id: `na-${String(meeting.reachout_id)}`,
      title: `Собрание АН «${String(meeting.name || "группа")}»`,
      when: time ? `${time}${end}` : "время не указано",
      startsAt: time || null,
      venue: String(meeting.location || meeting.group || "Место указано в списке"),
      address: String(meeting.formatted_address || meeting.address || ""),
      lat: typeof meeting.latitude === "number" ? meeting.latitude : null,
      lon: typeof meeting.longitude === "number" ? meeting.longitude : null,
      price: "Бесплатно",
      free: true,
      summary: String(meeting.notes || "Открытое собрание Анонимных Наркоманов. Расписание может измениться, его лучше сверить на странице группы."),
      worth: "Вход свободный. Это собрание поддержки, а не городская афиша.",
      url: String(meeting.url || "https://na-russia.org"),
      source: "Reachout",
      lane: "meet",
      group: "support",
      sub: "na",
      kind: "meeting" as const,
    };
  });
}

async function loadPlaces(city: { lat: number; lon: number }, subs: string[]): Promise<DayEvent[]> {
  const parts: string[] = [];
  if (subs.includes("basketball")) {
    parts.push(`node["leisure"="pitch"]["sport"="basketball"](around:7000,${city.lat},${city.lon});`);
  }
  if (subs.includes("football")) {
    parts.push(`node["leisure"="pitch"]["sport"="soccer"](around:7000,${city.lat},${city.lon});`);
  }
  if (subs.includes("nightclub")) {
    parts.push(`node["amenity"="nightclub"](around:7000,${city.lat},${city.lon});`);
  }
  const query = `[out:json][timeout:18];(${parts.join("")});out 30;`;
  const response = await outboundFetch("https://maps.mail.ru/osm/tools/overpass/api/interpreter", {
    method: "POST",
    timeoutMs: 22000,
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `data=${encodeURIComponent(query)}`,
  });
  if (!response.ok) throw new Error("overpass");
  const body = (await response.json()) as {
    elements?: Array<{ id: number; lat?: number; lon?: number; tags?: Record<string, string> }>;
  };
  return (body.elements || [])
    .filter((element) => typeof element.lat === "number" && typeof element.lon === "number")
    .map((element) => {
      const tags = element.tags || {};
      const night = tags.amenity === "nightclub";
      const basketball = tags.sport === "basketball";
      const sub = night ? "nightclub" : basketball ? "basketball" : "football";
      const place = placeOf(sub);
      const hours = tags.opening_hours || "";
      return {
        id: `osm-${element.id}`,
        title: tags.name || (night ? "Ночной клуб" : basketball ? "Баскетбольная площадка" : "Футбольная площадка"),
        when: hours || "часы не указаны",
        startsAt: null,
        venue: tags.name || "Площадка на карте",
        address: [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(", "),
        lat: element.lat ?? null,
        lon: element.lon ?? null,
        price: night ? "Цену клуб не указал" : "Обычно бесплатно, если площадка открыта",
        free: !night,
        summary: night
          ? "Клуб отмечен на карте OpenStreetMap. Сегодняшней программы и цены в источнике нет."
          : "Площадка отмечена на карте. Отдельного дворового сбора источник не публикует.",
        worth: night
          ? "Идти стоит только если клуб открыт и программа вам подходит. Это лучше проверить на месте или у клуба."
          : "Прийти можно, если площадка свободна. Это место для игры, а не объявленный матч.",
        url: `https://www.openstreetmap.org/node/${element.id}`,
        source: "OpenStreetMap",
        lane: place.lane,
        group: place.group,
        sub,
        kind: "place" as const,
      };
    });
}

async function loadKassir(query: EventQuery): Promise<DayEvent[]> {
  const host = "vl";
  const response = await outboundFetch(`https://${host}.kassir.ru/`, {
    timeoutMs: 18000,
    headers: { accept: "text/html", "user-agent": "Mozilla/5.0" },
  });
  if (!response.ok) throw new Error("kassir");
  const finalHost = hostOf(response.url);
  if (finalHost && finalHost !== `${host}.kassir.ru`) return [];
  const range = localRange(CITY.utc, query.when);
  const html = await response.text();
  const events: DayEvent[] = [];
  for (const item of jsonLdEvents(html)) {
    const start = String(item.startDate || "");
    if (!start || start.slice(0, 10) < range.from || start.slice(0, 10) > range.to) continue;
    const location = item.location && typeof item.location === "object" ? (item.location as Record<string, unknown>) : {};
    const offer = item.offers && typeof item.offers === "object" ? (item.offers as Record<string, unknown>) : {};
    const priceValue = typeof offer.price === "number" ? offer.price : Number(offer.price);
    const free = priceValue === 0;
    const sub = kassirSub(String(item.url || ""));
    const place = placeOf(sub);
    const clock = start.includes("T") ? start.slice(11, 16) : "";
    events.push({
      id: `ks-${String(item.url || item.name)}`,
      title: String(item.name || "Событие"),
      when: range.from === range.to ? clock || "время не указано" : `${start.slice(8, 10)}.${start.slice(5, 7)} ${clock}`.trim(),
      startsAt: start.slice(0, 16),
      venue: String(location.name || "Место не указано"),
      address: String(location.address || "").replace(/\s+/g, " ").trim(),
      lat: null,
      lon: null,
      price: Number.isFinite(priceValue) ? (free ? "Бесплатно" : `от ${priceValue} ₽`) : "Цена не указана",
      free,
      summary: String(item.description || "Билеты и время указаны на странице Kassir."),
      worth: worthText(free, Number.isFinite(priceValue) ? `от ${priceValue} ₽` : undefined, false),
      url: String(item.url || `https://${host}.kassir.ru/`),
      source: "Kassir",
      lane: place.lane,
      group: place.group,
      sub,
      kind: "event",
    });
  }
  return events;
}

function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

function fromVl(item: VlItem, range: { from: string; to: string }, pageDay: string): DayEvent | null {
  const slot = vlSlot(item, range, pageDay);
  if (!slot) return null;
  return {
    id: `vl-${item.id}`,
    title: item.title,
    ...slot,
    venue: item.venue,
    address: item.address,
    lat: null,
    lon: null,
    price: "",
    free: false,
    summary: "",
    worth: item.moreSessions ? `Ещё сеансов: ${item.moreSessions}.` : "",
    url: item.url,
    source: "VL.ru",
    ...placeOf(item.sub),
    sub: item.sub,
    kind: "event",
    image: item.image,
  };
}

function fromVlFilm(film: VlFilm, today: string): DayEvent {
  return {
    id: `kino-${film.id}`,
    title: film.title,
    when: film.time || "сегодня",
    startsAt: film.time ? `${today}T${film.time.padStart(5, "0")}` : today,
    venue: film.cinema ? `Кинотеатр «${film.cinema}»` : "Кинотеатры города",
    address: "",
    lat: null,
    lon: null,
    price: "",
    free: false,
    summary: "Указан ближайший сеанс. Все сеансы и билеты — на kino.vl.ru.",
    worth: "",
    url: film.url,
    source: "VL.ru",
    ...placeOf("cinema"),
    sub: "cinema",
    kind: "event",
    image: film.image,
  };
}

/** VL.ru gives addresses without coordinates. Other sources often know the same address. */
export function shareCoordinates(events: DayEvent[]): DayEvent[] {
  const key = (address: string) => {
    const match = address.toLowerCase().replace(/ё/g, "е").match(/([а-я-]{5,})[^а-я\d]*(?:ул\.?|улица|пр-т|проспект)?[,\s]*(\d+[а-я]?)(?![а-я])/);
    return match ? `${match[1]} ${match[2]}` : "";
  };
  const known = new Map<string, { lat: number; lon: number }>();
  for (const { address, lat, lon } of events) {
    if (lat != null && lon != null && key(address)) known.set(key(address), { lat, lon });
  }
  return events.map((event) =>
    event.lat == null && known.has(key(event.address)) ? { ...event, ...known.get(key(event.address)) } : event,
  );
}

function jsonLdEvents(html: string): Array<Record<string, unknown>> {
  const events: Array<Record<string, unknown>> = [];
  const blocks = html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi);
  for (const block of blocks) {
    try {
      collectEvents(JSON.parse(block[1]), events);
    } catch {
      // Skip a broken block and keep the rest of the page.
    }
  }
  return events;
}

function collectEvents(value: unknown, events: Array<Record<string, unknown>>) {
  if (Array.isArray(value)) {
    for (const item of value) collectEvents(item, events);
    return;
  }
  if (!value || typeof value !== "object") return;
  const item = value as Record<string, unknown>;
  if (Array.isArray(item["@graph"])) collectEvents(item["@graph"], events);
  const type = item["@type"];
  if (type === "Event" || (Array.isArray(type) && type.includes("Event"))) events.push(item);
}

function kassirSub(url: string): string {
  if (url.includes("/koncert")) return "music";
  if (url.includes("/teatr")) return "theatre";
  if (url.includes("/detyam")) return "kids";
  if (url.includes("/sport")) return "sport";
  if (url.includes("/vystav") || url.includes("/muzey")) return "exhibition";
  if (url.includes("/cirk") || url.includes("/shou")) return "circus";
  if (url.includes("/stand")) return "standup";
  return "other";
}

export function localNow(utc: number, at = Date.now()): string {
  return new Date(at + utc * 3_600_000).toISOString().slice(0, 16);
}

/** First and last local day of the period, both included. */
export function localRange(utc: number, when: EventPeriod, at = Date.now()): { from: string; to: string } {
  const day = (offset: number) => localNow(utc, at + offset * 86_400_000).slice(0, 10);
  if (when === "today") return { from: day(0), to: day(0) };
  if (when === "tomorrow") return { from: day(1), to: day(1) };
  if (when === "week") return { from: day(0), to: day(6) };
  const saturday = 6 - new Date(`${day(0)}T00:00:00Z`).getUTCDay();
  return { from: day(saturday), to: day(saturday + 1) };
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

export function dedupeEvents(events: DayEvent[]): DayEvent[] {
  const plain = (text: string) => text.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim();
  const seen = new Set<string>();
  return events.filter((event) => {
    // Sources write addresses differently, so the same show is matched by title and start time.
    const timed = event.kind === "event" && event.startsAt?.includes("T");
    const key = [
      event.kind,
      plain(event.title),
      timed ? event.startsAt?.slice(0, 16) : event.when,
      timed ? "" : plain(event.address || event.venue),
    ].join("|");
    // Day pages load first and know the exact time, so the first copy of an id is kept.
    if (seen.has(key) || seen.has(event.id)) return false;
    seen.add(key).add(event.id);
    return true;
  });
}

/** By day; inside a day what is still ahead goes first, then all-day events, then what has already begun. */
export function sortEvents(events: DayEvent[], now: string): DayEvent[] {
  const key = (event: DayEvent) => {
    if (event.kind !== "event") return `~${event.kind}${event.startsAt || ""}`;
    const start = event.startsAt || "";
    const day = start.slice(0, 10) < now.slice(0, 10) ? now.slice(0, 10) : start.slice(0, 10);
    const rank = !start.includes("T") ? 1 : start.slice(0, 16) < now ? 2 : 0;
    return `${day}|${rank}|${start.slice(11, 16)}`;
  };
  const keys = new Map(events.map((event) => [event, key(event)]));
  return events.sort((a, b) => ((keys.get(a) || "") < (keys.get(b) || "") ? -1 : keys.get(a) === keys.get(b) ? 0 : 1));
}

function placeOf(sub: string): { lane: string; group: string } {
  const table: Record<string, { lane: string; group: string }> = {
    theatre: { lane: "stage", group: "scene" },
    music: { lane: "stage", group: "scene" },
    standup: { lane: "stage", group: "scene" },
    ballet: { lane: "stage", group: "scene" },
    circus: { lane: "stage", group: "scene" },
    festival: { lane: "stage", group: "scene" },
    cinema: { lane: "stage", group: "screen" },
    exhibition: { lane: "stage", group: "show" },
    art: { lane: "stage", group: "show" },
    fair: { lane: "city", group: "town" },
    cityevent: { lane: "city", group: "town" },
    party: { lane: "night", group: "parties" },
    nightclub: { lane: "night", group: "clubs" },
    sport: { lane: "sport", group: "matches" },
    basketball: { lane: "sport", group: "yards" },
    football: { lane: "sport", group: "yards" },
    lecture: { lane: "meet", group: "talks" },
    workshop: { lane: "meet", group: "talks" },
    na: { lane: "meet", group: "support" },
    games: { lane: "meet", group: "gather" },
    dating: { lane: "meet", group: "gather" },
    other: { lane: "meet", group: "gather" },
    tour: { lane: "city", group: "walk" },
    outdoor: { lane: "city", group: "walk" },
    kids: { lane: "city", group: "family" },
    food: { lane: "city", group: "table" },
  };
  return table[sub] || { lane: "meet", group: "gather" };
}

function worthText(free: boolean, price: string | undefined, place: boolean): string {
  if (place) return "Это точка на карте, а не объявленное событие.";
  if (free) return "Вход бесплатный. Время лучше сверить на странице события.";
  if (price) return `${price}. Отзывов в источнике нет, решение за вами.`;
  return "Цену источник не назвал. Перед выходом откройте страницу события.";
}

function weekday(city: { utc: number }, when: "today" | "tomorrow"): number {
  const now = new Date(Date.now() + city.utc * 3600 * 1000 + (when === "tomorrow" ? 86400000 : 0));
  return now.getUTCDay();
}
