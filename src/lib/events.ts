import { cityById, SPONTANNO_SUBS, subsFor } from "./event-tree";
import { outboundFetch } from "./net";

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

export async function loadEvents(query: EventQuery): Promise<{ events: DayEvent[]; note: string; city: ReturnType<typeof cityById> }> {
  const city = cityById(query.city);
  const key = JSON.stringify(query);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) {
    return { events: hit.events, note: hit.note, city };
  }

  const wanted = query.sub ? [query.sub] : subsFor(query.lane, query.group);
  const notes: string[] = [];
  const events: DayEvent[] = [];

  const spontanno = wanted.filter((id) => SPONTANNO_SUBS.has(id));
  const browseAll = !query.lane && !query.group && !query.sub;
  if (spontanno.length) {
    try {
      events.push(...(await loadSpontanno(city.name, query, browseAll ? [] : spontanno)));
    } catch {
      notes.push("Афиша СПОНТАННО сейчас не ответила.");
    }
  }

  if (wanted.includes("na")) {
    try {
      events.push(...(await loadMeetings(city, query.when)));
    } catch {
      notes.push("Расписание собраний сейчас не ответило.");
    }
  }

  const places = wanted.filter((id) => id === "nightclub" || id === "basketball" || id === "football");
  if (places.length) {
    try {
      events.push(...(await loadPlaces(city, places)));
    } catch {
      notes.push("Площадки OpenStreetMap сейчас не ответили.");
    }
  }

  const filtered = events.filter((event) => {
    if (query.freeOnly && !event.free) return false;
    if (query.query) {
      const hay = `${event.title} ${event.venue} ${event.summary}`.toLowerCase();
      if (!hay.includes(query.query.toLowerCase())) return false;
    }
    return true;
  });

  filtered.sort((a, b) => (a.startsAt || "99").localeCompare(b.startsAt || "99"));
  const note = notes.join(" ");
  cache.set(key, { at: Date.now(), events: filtered, note });
  return { events: filtered, note, city };
}

async function loadSpontanno(cityName: string, query: EventQuery, categories: string[]): Promise<DayEvent[]> {
  const events: DayEvent[] = [];
  const chunks: string[][] = [];
  if (!categories.length) chunks.push([]);
  for (let index = 0; index < categories.length; index += 5) chunks.push(categories.slice(index, index + 5));
  for (const chunk of chunks) {
    let cursor: string | undefined;
    for (let page = 0; page < 2; page += 1) {
      const args: Record<string, unknown> = {
        city: cityName,
        when: query.when,
        limit: 20,
      };
      if (chunk.length) args.categories = chunk;
      if (query.freeOnly) args.free_only = true;
      if (query.query) args.query = query.query;
      if (cursor) args.cursor = cursor;
      const payload = await callSpontanno("search_events", args);
      const batch = Array.isArray(payload.events) ? payload.events : [];
      for (const item of batch) events.push(fromSpontanno(item as Record<string, unknown>));
      cursor = typeof payload.next_cursor === "string" ? payload.next_cursor : undefined;
      if (!cursor || batch.length === 0) break;
    }
  }
  return events;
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

async function loadMeetings(city: { lat: number; lon: number; name: string }, when: "today" | "tomorrow"): Promise<DayEvent[]> {
  const day = weekday(city, when);
  const url = new URL("https://reachout.kurtrasmussen.com/api/v1/meetings/near");
  url.searchParams.set("lat", String(city.lat));
  url.searchParams.set("lng", String(city.lon));
  url.searchParams.set("radius_km", "30");
  url.searchParams.set("fellowship", "NA");
  url.searchParams.set("day", String(day));
  url.searchParams.set("limit", "40");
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

function weekday(city: { lon: number }, when: "today" | "tomorrow"): number {
  const offsetHours = Math.round(city.lon / 15);
  const now = new Date(Date.now() + offsetHours * 3600 * 1000 + (when === "tomorrow" ? 86400000 : 0));
  return now.getUTCDay();
}
