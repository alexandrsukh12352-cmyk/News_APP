"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EyeOff, Map as MapIcon, Maximize2, Minimize2, Search, Settings, SlidersHorizontal, X } from "lucide-react";
import { CategoryTree } from "@/components/category-tree";
import { EVENT_CATEGORIES, eventNodes } from "@/lib/event-categories";
import { toggleCategory } from "@/lib/filters";
import { countCategories, type Category } from "@/lib/taxonomy";
import { useBack } from "@/lib/use-back";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { EventMap } from "@/components/event-map";
import { CITY } from "@/lib/event-tree";
import { applyEventFilters } from "@/lib/event-filter";
import type { DayEvent, EventPeriod } from "@/lib/events";
import { toParagraphs } from "@/lib/text";
import type { VlDetails } from "@/lib/vl-afisha";

const PAGE = 24;

type MapView = "normal" | "full" | "hidden";
const MAP_KEY = "svodka-map";

function readMapView(): MapView {
  return typeof window !== "undefined" && localStorage.getItem(MAP_KEY) === "hidden" ? "hidden" : "normal";
}

const LABELS = new Map<string, string>();
(function collect(list: Category[]) {
  for (const item of list) {
    LABELS.set(item.id, item.label);
    collect(item.children || []);
  }
})(EVENT_CATEGORIES);

const PERIODS: { id: EventPeriod; label: string; count: string }[] = [
  { id: "today", label: "Сегодня", count: "на сегодня" },
  { id: "tomorrow", label: "Завтра", count: "на завтра" },
  { id: "weekend", label: "Выходные", count: "на выходные" },
  { id: "week", label: "Неделя", count: "на неделю" },
];

export function EventsPane({ onSettings }: { onSettings: () => void }) {
  const [when, setWhen] = useState<EventPeriod>("today");
  const [nodes, setNodes] = useState<string[]>([]);
  const [mapView, setMapView] = useState<MapView>(readMapView);
  const [freeOnly, setFreeOnly] = useState(false);
  const [detailsById, setDetailsById] = useState<Record<string, VlDetails | null>>({});
  const [filterOpen, setFilterOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [events, setEvents] = useState<DayEvent[]>([]);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<DayEvent | null>(null);
  const [pageState, setPageState] = useState({ key: "today||false|", visible: PAGE });
  const listRef = useRef<HTMLDivElement>(null);

  const chooseNode = (id: string) => setNodes((current) => toggleCategory(current, id));
  const showMap = (next: MapView) => {
    setMapView(next);
    localStorage.setItem(MAP_KEY, next === "hidden" ? "hidden" : "normal");
  };
  const applied = [
    ...nodes.map((id) => ({
      label: LABELS.get(id) || id,
      clear: () => setNodes((current) => current.filter((item) => item !== id)),
    })),
    ...(freeOnly ? [{ label: "Бесплатно", clear: () => setFreeOnly(false) }] : []),
  ];
  // Counts follow the search and "free", but not the choice itself, so other branches stay visible.
  const pool = useMemo(
    () => applyEventFilters(events, { when, freeOnly, query: query.trim() || undefined }),
    [events, when, freeOnly, query],
  );
  const counts = useMemo(() => countCategories(pool.map((event) => ({ cats: eventNodes(event) }))), [pool]);
  const shown = useMemo(
    () => applyEventFilters(events, { when, nodes, freeOnly, query: query.trim() || undefined }),
    [events, when, nodes, freeOnly, query],
  );
  useBack(filterOpen, () => setFilterOpen(false));
  useBack(Boolean(picked), () => setPicked(null));
  useBack(mapView === "full", () => setMapView("normal"));
  // Many venues come without coordinates, and an empty map only takes space.
  const hasPoints = shown.some((event) => event.lat != null);
  const filterKey = `${when}|${nodes.join()}|${freeOnly}|${query}`;
  const visible = pageState.key === filterKey ? pageState.visible : PAGE;
  const vlId = picked?.id.match(/^vl-(\d+)$/)?.[1] || "";
  const details = vlId ? detailsById[vlId] || null : null;
  const loadingDetails = Boolean(vlId) && !(vlId in detailsById);
  useEffect(() => {
    if (!loadingDetails) return;
    let cancelled = false;
    void fetch(`/api/event-details?id=${vlId}`)
      .then((response) => (response.ok ? (response.json() as Promise<VlDetails>) : null))
      .catch(() => null)
      .then((data) => {
        if (!cancelled) setDetailsById((current) => ({ ...current, [vlId]: data }));
      });
    return () => {
      cancelled = true;
    };
  }, [vlId, loadingDetails]);
  const pickEvent = useCallback((event: DayEvent | null) => {
    setPicked((current) => (event && current?.id === event.id ? null : event));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cacheKey = `svodka-events:${when}:${new Date().toISOString().slice(0, 10)}`;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const cached = readEventCache(cacheKey);
      setPicked(null);
      setError("");
      setNote(cached?.note || "");
      setEvents(cached?.events || []);
      setLoading(!cached);
      return readEventStream(`/api/events?when=${when}&stream=1`, (snapshot) => {
        if (cancelled) return;
        setEvents(snapshot.events);
        setNote(snapshot.note);
        setError("");
        if (snapshot.done) {
          setLoading(false);
          writeEventCache(cacheKey, snapshot.events, snapshot.note);
        }
      }).catch((reason: unknown) => {
        if (cancelled) return;
        if (!cached) setError(reason instanceof Error ? reason.message : "Не удалось загрузить события");
        setLoading(false);
      });
    });

    return () => {
      cancelled = true;
    };
  }, [when]);

  return (
    <div className="events-pane">
      <header className="topbar events-topbar">
        <div className="brand">
          <strong>Афиша</strong>
          <span className="event-count">
            {loading && shown.length === 0
              ? CITY.name
              : `${shown.length} ${PERIODS.find((item) => item.id === when)?.count}${loading ? ", ещё собираю" : ""}`}
          </span>
        </div>
        <button className="icon-btn topbar-settings" onClick={onSettings} aria-label="Настройки">
          <Settings size={20} />
        </button>
      </header>

      <div className="event-bar">
        <label className="event-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder="Название, место"
            aria-label="Поиск события"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <button className="filter-btn" onClick={() => setFilterOpen(true)}>
          <SlidersHorizontal size={16} />
          Фильтр
          {applied.length ? <span>{applied.length}</span> : null}
        </button>
        <div className="segmented" role="group" aria-label="День">
          {PERIODS.map((item) => (
            <button key={item.id} aria-pressed={when === item.id} onClick={() => setWhen(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="quick-row" aria-label="Категории">
        <button className={nodes.length ? "chip" : "chip active"} onClick={() => setNodes([])}>
          Всё
        </button>
        {EVENT_CATEGORIES.map((item) => {
          const on = nodes.includes(item.id);
          const inside = !on && nodes.some((id) => id.startsWith(`${item.id}.`));
          return (
            <button
              key={item.id}
              className={on ? "chip active" : inside ? "chip partly" : "chip"}
              aria-pressed={on}
              onClick={() => chooseNode(item.id)}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {applied.length ? (
        <div className="quick-row" aria-label="Включённые фильтры">
          {applied.map((item) => (
            <button
              key={item.label}
              className="chip applied"
              aria-label={`Убрать фильтр: ${item.label}`}
              onClick={item.clear}
            >
              {item.label} <X size={14} />
            </button>
          ))}
        </div>
      ) : null}

      {filterOpen ? (
        <div className="overlay">
          <button className="overlay-dim" aria-label="Закрыть фильтр" onClick={() => setFilterOpen(false)} />
          <aside className="filter-panel sheet-panel">
            <div className="filter-head">
              <h2>Фильтр</h2>
              {applied.length ? (
                <button
                  className="text-btn"
                  onClick={() => {
                    setNodes([]);
                    setFreeOnly(false);
                  }}
                >
                  Сбросить
                </button>
              ) : null}
            </div>
            <div className="filter-scroll">
              <section>
                <h3>Что ищете</h3>
                <p className="muted">Можно выбрать несколько.</p>
                <CategoryTree categories={EVENT_CATEGORIES} counts={counts} selected={nodes} onToggle={chooseNode} hideEmpty />
              </section>
              <label className="check-row">
                <Switch checked={freeOnly} onCheckedChange={(checked) => setFreeOnly(Boolean(checked))} />
                Только бесплатные
              </label>
              <p className="muted">У событий VL.ru цена видна только в открытой карточке, сюда они не попадут.</p>
            </div>
            <div className="filter-actions">
              <Button onClick={() => setFilterOpen(false)}>Показать: {shown.length}</Button>
            </div>
          </aside>
        </div>
      ) : null}

      <div className={hasPoints && mapView !== "hidden" ? "events-stage" : "events-stage no-map"}>
      {hasPoints && mapView !== "hidden" ? (
        <div className={mapView === "full" ? "map-box full" : "map-box"}>
          <EventMap
            lat={CITY.lat}
            lon={CITY.lon}
            events={shown}
            onPick={pickEvent}
            selectedId={picked?.id ?? null}
          />
          <div className="map-actions">
            {mapView === "full" ? (
              <button onClick={() => showMap("normal")}>
                <Minimize2 size={16} /> Свернуть
              </button>
            ) : (
              <>
                <button onClick={() => setMapView("full")}>
                  <Maximize2 size={16} /> На весь экран
                </button>
                <button onClick={() => showMap("hidden")}>
                  <EyeOff size={16} /> Скрыть карту
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}

      <div className="events-side">
      {picked ? (
        <article className="event-card picked">
          <div className="event-picked-head">
            <strong>{picked.title}</strong>
            <button type="button" className="text-btn" onClick={() => setPicked(null)}>
              Свернуть
            </button>
          </div>
          <p>
            <b>{picked.when}</b>, {picked.venue}
            {picked.address ? `, ${picked.address}` : ""}
          </p>
          {details?.price || picked.price ? <p>{details?.price || picked.price}</p> : null}
          {details?.sessions.length ? <p className="muted">{details.sessions.join("; ")}</p> : null}
          {loadingDetails ? <p className="muted">Загружаю цену и описание…</p> : null}
          <div className="event-about">
            {toParagraphs(details?.summary || picked.summary).map((text, index) => (
              <p key={index}>{text}</p>
            ))}
          </div>
          {picked.worth ? <p className="muted">{picked.worth}</p> : null}
          <a href={picked.url} target="_blank" rel="noreferrer">
            Открыть источник
          </a>
        </article>
      ) : null}

      {hasPoints && mapView === "hidden" ? (
        <button className="map-show" onClick={() => showMap("normal")}>
          <MapIcon size={16} /> Показать карту
        </button>
      ) : null}

      <div
        className="event-list"
        ref={listRef}
        onScroll={(event) => {
          const node = event.currentTarget;
          if (node.scrollTop + node.clientHeight > node.scrollHeight - 240) {
            setPageState({ key: filterKey, visible: Math.min(shown.length, visible + PAGE) });
          }
        }}
      >
        {loading && shown.length === 0 ? <p className="empty">Собираю, куда можно прийти…</p> : null}
        {error ? <p className="empty error">{error}</p> : null}
        {!loading && !error && shown.length === 0 ? (
          <p className="empty">Ничего не нашлось. Снимите фильтр или выберите другой день.</p>
        ) : null}
        {note ? <p className="muted event-note">{note}</p> : null}
        {shown.slice(0, visible).map((event) => (
          <button key={event.id} className="event-card" onClick={() => pickEvent(event)}>
            {event.image ? <img src={event.image} alt="" loading="lazy" decoding="async" /> : null}
            <span>
              {event.when}
              <b>{event.price}</b>
            </span>
            <strong>{event.title}</strong>
            <em>
              {event.venue}
              {event.address ? ` · ${event.address}` : ""}
            </em>
            {event.summary ? <small>{event.summary}</small> : null}
          </button>
        ))}
        {visible < shown.length ? (
          <button type="button" className="chip" onClick={() => setPageState({ key: filterKey, visible: visible + PAGE })}>
            Показать ещё
          </button>
        ) : null}
        <p className="muted event-note">
          Источники:{" "}
          <a href="https://www.vl.ru/afisha/vladivostok" target="_blank" rel="noreferrer">
            Афиша VL.ru
          </a>
          ,{" "}
          <a href="https://spontanno.space" target="_blank" rel="noreferrer">
            СПОНТАННО
          </a>
          ,{" "}
          <a href="https://vl.kassir.ru/" target="_blank" rel="noreferrer">
            Kassir
          </a>
          , собрания Reachout, площадки OpenStreetMap.
        </p>
      </div>
      </div>
      </div>
    </div>
  );
}

async function readEventStream(
  url: string,
  onSnapshot: (snapshot: { events: DayEvent[]; note: string; done: boolean }) => void,
) {
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Не удалось загрузить события");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawDone = false;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const payload = JSON.parse(line) as {
        type?: string;
        events?: DayEvent[];
        note?: string;
        error?: string;
      };
      if (payload.type === "error") throw new Error(payload.error || "Не удалось загрузить события");
      onSnapshot({
        events: payload.events || [],
        note: payload.note || "",
        done: payload.type === "done",
      });
      if (payload.type === "done") sawDone = true;
    }
  }
  if (!sawDone) throw new Error("Не удалось загрузить события");
}

function readEventCache(key: string): { events: DayEvent[]; note: string } | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; events?: DayEvent[]; note?: string };
    if (!parsed.at || Date.now() - parsed.at > 10 * 60 * 1000 || !Array.isArray(parsed.events)) return null;
    return { events: parsed.events, note: parsed.note || "" };
  } catch {
    return null;
  }
}

function writeEventCache(key: string, events: DayEvent[], note: string) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), events, note }));
  } catch {
    // A full session store should not block the list.
  }
}
