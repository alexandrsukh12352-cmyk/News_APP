"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, Settings, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { EventMap } from "@/components/event-map";
import { EVENT_CITIES, EVENT_TREE, cityById } from "@/lib/event-tree";
import { applyEventFilters } from "@/lib/event-filter";
import type { DayEvent } from "@/lib/events";

const PAGE = 24;

export function EventsPane({ onSettings }: { onSettings: () => void }) {
  const [city, setCity] = useState("moscow");
  const [when, setWhen] = useState<"today" | "tomorrow">("today");
  const [lane, setLane] = useState<string | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  const [freeOnly, setFreeOnly] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [events, setEvents] = useState<DayEvent[]>([]);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<DayEvent | null>(null);
  const [pageState, setPageState] = useState({ key: "moscow|today|||false|", visible: PAGE });
  const listRef = useRef<HTMLDivElement>(null);

  const selectedCity = cityById(city);
  const laneDef = EVENT_TREE.find((item) => item.id === lane) || null;
  const subDef = laneDef?.groups.flatMap((item) => item.subs).find((item) => item.id === sub) || null;
  const chooseLane = (id: string | null) => {
    setLane(id);
    setSub(null);
  };
  const applied = [
    laneDef ? { label: laneDef.label, clear: () => chooseLane(null) } : null,
    subDef ? { label: subDef.label, clear: () => setSub(null) } : null,
    freeOnly ? { label: "Бесплатно", clear: () => setFreeOnly(false) } : null,
  ].filter((item) => item !== null);
  const shown = useMemo(
    () =>
      applyEventFilters(events, {
        city,
        when,
        lane: lane || undefined,
        sub: sub || undefined,
        freeOnly,
        query: query.trim() || undefined,
      }),
    [events, city, when, lane, sub, freeOnly, query],
  );
  const filterKey = `${city}|${when}|${lane || ""}|${sub || ""}|${freeOnly}|${query}`;
  const visible = pageState.key === filterKey ? pageState.visible : PAGE;
  const pickEvent = useCallback((event: DayEvent | null) => {
    setPicked((current) => (event && current?.id === event.id ? null : event));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cacheKey = `svodka-events:${city}:${when}:${new Date().toISOString().slice(0, 10)}`;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const cached = readEventCache(cacheKey);
      setPicked(null);
      setError("");
      setNote(cached?.note || "");
      setEvents(cached?.events || []);
      setLoading(!cached);
      return readEventStream(`/api/events?city=${encodeURIComponent(city)}&when=${when}&stream=1`, (snapshot) => {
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
  }, [city, when]);

  return (
    <div className="events-pane">
      <header className="topbar">
        <div className="brand">
          <strong>Афиша</strong>
          <span className="event-count">
            {loading && shown.length === 0
              ? "куда можно прийти"
              : `${shown.length} на ${when === "today" ? "сегодня" : "завтра"}${loading ? ", ещё собираю" : ""}`}
          </span>
        </div>
        <label className="event-city">
          <span>Город</span>
          <select
            aria-label="Город"
            value={city}
            onChange={(event) => {
              setCity(event.target.value);
              setPicked(null);
            }}
          >
            {EVENT_CITIES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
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
          <button aria-pressed={when === "today"} onClick={() => setWhen("today")}>
            Сегодня
          </button>
          <button aria-pressed={when === "tomorrow"} onClick={() => setWhen("tomorrow")}>
            Завтра
          </button>
        </div>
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
          <aside className="filter-panel">
            <div className="filter-scroll">
              <div className="filter-head">
                <h2>Фильтр</h2>
                {applied.length ? (
                  <button
                    className="text-btn"
                    onClick={() => {
                      chooseLane(null);
                      setFreeOnly(false);
                    }}
                  >
                    Сбросить
                  </button>
                ) : null}
              </div>
              <section>
                <h3>Что ищете</h3>
                <div className="chip-row">
                  <button className={!lane ? "chip active" : "chip"} onClick={() => chooseLane(null)}>
                    Всё
                  </button>
                  {EVENT_TREE.map((item) => (
                    <button
                      key={item.id}
                      className={lane === item.id ? "chip active" : "chip"}
                      onClick={() => chooseLane(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </section>
              {laneDef ? (
                <section>
                  <h3>{laneDef.label}</h3>
                  <div className="chip-row">
                    {laneDef.groups.flatMap((entry) =>
                      entry.subs.map((item) => (
                        <button
                          key={item.id}
                          className={sub === item.id ? "chip active" : "chip"}
                          onClick={() => setSub(sub === item.id ? null : item.id)}
                        >
                          {item.label}
                        </button>
                      )),
                    )}
                  </div>
                </section>
              ) : null}
              <label className="check-row">
                <Switch checked={freeOnly} onCheckedChange={(checked) => setFreeOnly(Boolean(checked))} />
                Только бесплатные
              </label>
            </div>
            <div className="filter-actions">
              <Button onClick={() => setFilterOpen(false)}>Показать: {shown.length}</Button>
            </div>
          </aside>
        </div>
      ) : null}

      <div className="events-stage">
      <EventMap
        lat={selectedCity.lat}
        lon={selectedCity.lon}
        events={shown}
        onPick={pickEvent}
        selectedId={picked?.id ?? null}
      />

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
            {picked.when} · {picked.venue}
          </p>
          <p>{picked.price}</p>
          <p>{picked.summary}</p>
          <p className="muted">{picked.worth}</p>
          <a href={picked.url} target="_blank" rel="noreferrer">
            Открыть источник
          </a>
        </article>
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
            <span>
              {event.when}
              <b>{event.price}</b>
            </span>
            <strong>{event.title}</strong>
            <em>
              {event.venue}
              {event.address ? ` · ${event.address}` : ""}
            </em>
            <small>{event.worth}</small>
          </button>
        ))}
        {visible < shown.length ? (
          <button type="button" className="chip" onClick={() => setPageState({ key: filterKey, visible: visible + PAGE })}>
            Показать ещё
          </button>
        ) : null}
        <p className="muted event-note">
          События:{" "}
          <a href="https://spontanno.space" target="_blank" rel="noreferrer">
            СПОНТАННО
          </a>
          . Собрания:{" "}
          <a href="https://reachout.kurtrasmussen.com/" target="_blank" rel="noreferrer">
            Reachout
          </a>
          . Площадки: OpenStreetMap. Афиша:{" "}
          <a href="https://kudago.com" target="_blank" rel="noreferrer">
            KudaGo
          </a>
          . Билеты:{" "}
          <a href="https://www.kassir.ru/" target="_blank" rel="noreferrer">
            Kassir
          </a>
          . Владивосток:{" "}
          <a href="https://www.vl.ru/afisha/vladivostok" target="_blank" rel="noreferrer">
            VL.ru
          </a>
          .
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
