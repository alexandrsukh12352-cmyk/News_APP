import { cityById, SPONTANNO_SUBS } from "./event-tree";
import { applyEventFilters } from "./event-filter";
import { outboundFetch } from "./net";
import { stripHtml } from "./text";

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
};

export type EventQuery = {
  city: string;
  when: "today" | "tomorrow";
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
  city: ReturnType<typeof cityById>;
  done: boolean;
};

export async function loadEvents(
  query: EventQuery,
  onUpdate?: (snapshot: EventSnapshot) => void,
): Promise<{ events: DayEvent[]; note: string; city: ReturnType<typeof cityById> }> {
  const city = cityById(query.city);
  const key = `${city.id}|${query.when}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) {
    const events = applyEventFilters(hit.events, query);
    onUpdate?.({ events, note: hit.note, city, done: true });
    return { events, note: hit.note, city };
  }

  const notes: string[] = [];
  const events: DayEvent[] = [];
  const spontanno = [...SPONTANNO_SUBS];
  const publish = (done: boolean) => {
    const ready = sortEvents(dedupeEvents(events));
    onUpdate?.({ events: applyEventFilters(ready, query), note: notes.join(" "), city, done });
    return ready;
  };

  const jobs: Array<Promise<void>> = [];

  jobs.push(
    loadSpontanno(city.name, query, spontanno, (batch) => {
      events.push(...batch);
      publish(false);
    })
      .then((result) => {
        if (result.partial) notes.push("СПОНТАННО успел отдать не все страницы.");
        publish(false);
      })
      .catch(() => {
        notes.push("Афиша СПОНТАННО сейчас не ответила.");
        publish(false);
      }),
  );

  jobs.push(
    loadMeetings(city, query.when)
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
    loadKassir(city.id, query)
      .then((rows) => {
        events.push(...rows);
        publish(false);
      })
      .catch(() => {
        notes.push("Афиша Kassir сейчас не ответила.");
        publish(false);
      }),
  );

  if (KUDAGO_CITIES[city.id]) {
    jobs.push(
      loadKudago(city.id, query.when, (batch) => {
        events.push(...batch);
        publish(false);
      }).catch(() => {
        notes.push("Афиша KudaGo сейчас не ответила.");
        publish(false);
      }),
    );
  }

  if (city.id === "vladivostok") {
    jobs.push(
      loadVlAfisha(query)
        .then((rows) => {
          events.push(...rows);
          publish(false);
        })
        .catch(() => {
          notes.push("Афиша VL.ru сейчас не ответила.");
          publish(false);
        }),
    );
  }

  await Promise.all(jobs);

  const ready = publish(true);
  const note = notes.join(" ");
  cache.set(key, { at: Date.now(), events: ready, note });
  return { events: applyEventFilters(ready, query), note, city };
}

async function loadSpontanno(
  cityName: string,
  query: EventQuery,
  categories: string[],
  onBatch?: (batch: DayEvent[]) => void,
): Promise<{ events: DayEvent[]; partial: boolean }> {
  const events: DayEvent[] = [];
  const pending = categories.length ? [...categories] : [""];
  const started = Date.now();
  let partial = false;

  async function worker() {
    while (pending.length) {
      if (Date.now() - started > 20000) {
        partial = true;
        return;
      }
      const category = pending.shift();
      if (category == null) return;
      let cursor: string | undefined;
      for (let page = 0; page < 12; page += 1) {
        if (Date.now() - started > 20000) {
          partial = true;
          return;
        }
        const args: Record<string, unknown> = {
          city: cityName,
          when: query.when,
          limit: 20,
        };
        if (category) args.categories = [category];
        if (cursor) args.cursor = cursor;
        const payload = await callSpontanno("search_events", args);
        const batch = (Array.isArray(payload.events) ? payload.events : []).map((item) =>
          fromSpontanno(item as Record<string, unknown>),
        );
        events.push(...batch);
        if (batch.length) onBatch?.(batch);
        cursor = typeof payload.next_cursor === "string" ? payload.next_cursor : undefined;
        if (!cursor || batch.length === 0) break;
        if (page === 11) partial = true;
      }
    }
  }

  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
  return { events, partial };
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
    result?: { structuredContent?: Record<string, unknown> };
  };
  return body.result?.structuredContent ?? {};
}

function fromSpontanno(item: Record<string, unknown>): DayEvent {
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
    when: String(item.when || "время не указано"),
    startsAt: typeof item.starts_at === "string" ? item.starts_at : null,
    venue: venue.name || "Место не указано",
    address: venue.address || "",
    lat: typeof venue.lat === "number" ? venue.lat : null,
    lon: typeof venue.lon === "number" ? venue.lon : null,
    price: price.text || (free ? "Бесплатно" : "Цена не указана"),
    free,
    summary: String(item.description || item.summary || first?.name || ""),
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

const KUDAGO_CITIES: Record<string, string> = {
  moscow: "msk",
  spb: "spb",
  ekb: "ekb",
  kzn: "kzn",
  nnv: "nnv",
};

const KUDAGO_SUBS: Record<string, string> = {
  concert: "music",
  theater: "theatre",
  exhibition: "exhibition",
  party: "party",
  festival: "festival",
  kids: "kids",
  education: "lecture",
  tour: "tour",
  cinema: "cinema",
  comedy: "standup",
  circus: "circus",
  "stand-up": "standup",
  recreation: "outdoor",
  quest: "games",
  games: "games",
  photo: "art",
};

const KUDAGO_PAGE = 100;
const KUDAGO_MAX_PAGES = 8;

type KudagoEvent = {
  id: number;
  title?: string;
  short_title?: string;
  description?: string;
  dates?: { start?: number; end?: number }[];
  place?: { title?: string; address?: string; coords?: { lat?: number; lon?: number } } | null;
  price?: string;
  is_free?: boolean;
  categories?: string[];
  site_url?: string;
};

async function loadKudago(cityId: string, when: "today" | "tomorrow", onBatch: (batch: DayEvent[]) => void) {
  const utc = cityById(cityId).utc;
  const dayStart = Date.parse(`${localDay(cityId, when)}T00:00:00Z`) / 1000 - utc * 3600;
  const page = async (number: number) => {
    const url = new URL("https://kudago.com/public-api/v1.4/events/");
    url.search = new URLSearchParams({
      lang: "ru",
      location: KUDAGO_CITIES[cityId],
      actual_since: String(dayStart),
      actual_until: String(dayStart + 86400),
      page_size: String(KUDAGO_PAGE),
      page: String(number),
      fields: "id,title,short_title,description,dates,place,price,is_free,categories,site_url",
      expand: "place",
      text_format: "text",
    }).toString();
    const response = await outboundFetch(url.toString(), { timeoutMs: 15000, headers: { accept: "application/json" } });
    if (!response.ok) throw new Error("kudago");
    const body = (await response.json()) as { count?: number; results?: KudagoEvent[] };
    onBatch((body.results || []).flatMap((item) => fromKudago(item, dayStart, utc) ?? []));
    return body.count || 0;
  };
  const pages = Math.min(KUDAGO_MAX_PAGES, Math.ceil((await page(1)) / KUDAGO_PAGE));
  await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, index) => page(index + 2)));
}

/** dayStart is the local midnight as a UTC timestamp in seconds. */
export function fromKudago(item: KudagoEvent, dayStart: number, utc: number): DayEvent | null {
  const slot = (item.dates || []).find(
    (date) => (date.start || 0) < dayStart + 86400 && (date.end || date.start || 0) >= dayStart,
  );
  const title = item.short_title || item.title || "";
  if (!slot || !title || item.categories?.includes("stock") || item.categories?.includes("shopping")) return null;
  const local = (seconds: number) => new Date((seconds + utc * 3600) * 1000).toISOString();
  const startsToday = (slot.start || 0) >= dayStart;
  const clock = startsToday ? local(slot.start || 0).slice(11, 16) : "";
  const timed = clock && clock !== "00:00";
  const end = slot.end || 0;
  const until =
    end > dayStart + 86400 && end < dayStart + 366 * 86400
      ? `идёт до ${local(end).slice(8, 10)}.${local(end).slice(5, 7)}`
      : "в течение дня";
  const sub = item.categories?.map((slug) => KUDAGO_SUBS[slug]).find(Boolean) || "other";
  const free = Boolean(item.is_free);
  return {
    id: `kg-${item.id}`,
    title: title[0].toUpperCase() + title.slice(1),
    when: timed ? clock : until,
    startsAt: timed ? clock : null,
    venue: item.place?.title || "Место не указано",
    address: item.place?.address || "",
    lat: item.place?.coords?.lat ?? null,
    lon: item.place?.coords?.lon ?? null,
    price: free ? "Бесплатно" : item.price || "Цена не указана",
    free,
    summary: stripHtml(item.description || ""),
    worth: worthText(free, item.price, false),
    url: item.site_url || "https://kudago.com",
    source: "KudaGo",
    ...placeOf(sub),
    sub,
    kind: "event",
  };
}

const KASSIR_HOSTS: Record<string, string> = {
  moscow: "msk",
  spb: "spb",
  ekb: "ekb",
  kzn: "kzn",
  nnv: "nn",
  nsk: "nsk",
  rostov: "rnd",
  perm: "perm",
  krd: "krd",
  kaliningrad: "kgd",
  voronezh: "vrn",
  vladivostok: "vl",
};

async function loadKassir(cityId: string, query: EventQuery): Promise<DayEvent[]> {
  const host = KASSIR_HOSTS[cityId];
  if (!host) return [];
  const response = await outboundFetch(`https://${host}.kassir.ru/`, {
    timeoutMs: 18000,
    headers: { accept: "text/html", "user-agent": "Mozilla/5.0" },
  });
  if (!response.ok) throw new Error("kassir");
  const finalHost = hostOf(response.url);
  if (finalHost && finalHost !== `${host}.kassir.ru`) return [];
  const day = localDay(cityId, query.when);
  const html = await response.text();
  const events: DayEvent[] = [];
  for (const item of jsonLdEvents(html)) {
    const start = String(item.startDate || "");
    if (!start.startsWith(day)) continue;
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
      when: clock || "время не указано",
      startsAt: clock || null,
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

async function loadVlAfisha(query: EventQuery): Promise<DayEvent[]> {
  let response: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await outboundFetch("https://www.vl.ru/afisha/vladivostok", {
        timeoutMs: 18000,
        headers: { accept: "text/html", "user-agent": "Mozilla/5.0" },
      });
      if (response.ok) break;
    } catch {
      response = null;
    }
  }
  if (!response?.ok) throw new Error("vl");
  const day = localDay("vladivostok", query.when);
  const html = await response.text();
  const events: DayEvent[] = [];
  for (const item of jsonLdEvents(html)) {
    const start = String(item.startDate || "").slice(0, 10);
    const end = String(item.endDate || start).slice(0, 10);
    if (!start || day < start || day > end) continue;
    const location = item.location && typeof item.location === "object" ? (item.location as Record<string, unknown>) : {};
    const sub = vlSub(String(item.name || ""), String(item["@type"] || ""));
    const place = placeOf(sub);
    events.push({
      id: `vl-${String(item.name)}-${start}`,
      title: String(item.name || "Событие"),
      when: start === day ? (query.when === "today" ? "сегодня в афише" : "завтра в афише") : "идёт в эти дни",
      startsAt: null,
      venue: String(location.name || "Место не указано"),
      address: String(location.address || ""),
      lat: null,
      lon: null,
      price: "Цена не указана",
      free: false,
      summary: String(item.description || "Описание и время лучше открыть на странице площадки."),
      worth: "Время и цену VL.ru в этой карточке не указал. Их лучше сверить на странице площадки.",
      url: String(location.url || "https://www.vl.ru/afisha/vladivostok"),
      source: "VL.ru",
      lane: place.lane,
      group: place.group,
      sub,
      kind: "event",
    });
  }
  return events;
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

function vlSub(title: string, type: string): string {
  const hay = `${title} ${type}`.toLowerCase();
  if (hay.includes("концерт") || hay.includes("music")) return "music";
  if (hay.includes("спектакл") || hay.includes("театр")) return "theatre";
  if (hay.includes("выстав")) return "exhibition";
  if (hay.includes("мастер")) return "workshop";
  if (hay.includes("дет") || hay.includes("ёлк") || hay.includes("елк")) return "kids";
  if (hay.includes("фитнес") || hay.includes("спорт")) return "sport";
  return "other";
}

function localDay(cityId: string, when: "today" | "tomorrow"): string {
  const now = new Date(Date.now() + cityById(cityId).utc * 3600 * 1000 + (when === "tomorrow" ? 86400000 : 0));
  return now.toISOString().slice(0, 10);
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
    const spot = event.startsAt && event.kind === "event" ? "" : plain(event.address || event.venue);
    const key = [event.kind, plain(event.title), clockOf(event) || event.when, spot].join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function clockOf(event: DayEvent): string {
  return event.startsAt?.match(/(?:^|T)(\d{2}:\d{2})/)?.[1] || "";
}

/** Timed events first and in order, then what runs all day, then plain places on the map. */
export function sortEvents(events: DayEvent[]): DayEvent[] {
  const rank = (event: DayEvent) => (event.kind === "place" ? 3 : event.kind === "meeting" ? 2 : clockOf(event) ? 0 : 1);
  return events.sort((a, b) => rank(a) - rank(b) || clockOf(a).localeCompare(clockOf(b)));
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
