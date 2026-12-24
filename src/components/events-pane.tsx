"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { EventMap } from "@/components/event-map";
import { EVENT_CITIES, EVENT_TREE, cityById } from "@/lib/event-tree";
import type { DayEvent } from "@/lib/events";

export function EventsPane() {
  const [city, setCity] = useState("moscow");
  const [when, setWhen] = useState<"today" | "tomorrow">("today");
  const [lane, setLane] = useState<string | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  const [freeOnly, setFreeOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [events, setEvents] = useState<DayEvent[]>([]);
  const [note, setNote] = useState("");
  const [loaded, setLoaded] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<DayEvent | null>(null);

  const selectedCity = cityById(city);
  const laneDef = EVENT_TREE.find((item) => item.id === lane) || null;
  const groupDef = laneDef?.groups.find((item) => item.id === group) || null;

  const params = useMemo(() => {
    const search = new URLSearchParams({ city, when });
    if (lane) search.set("lane", lane);
    if (group) search.set("group", group);
    if (sub) search.set("sub", sub);
    if (freeOnly) search.set("free", "1");
    if (query.trim()) search.set("q", query.trim());
    return search.toString();
  }, [city, when, lane, group, sub, freeOnly, query]);
  const loading = loaded !== params;
  const pickEvent = useCallback((event: DayEvent | null) => {
    setPicked((current) => (event && current?.id === event.id ? null : event));
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/events?${params}`)
      .then(async (response) => {
        const data = (await response.json()) as { events?: DayEvent[]; note?: string; error?: string };
        if (!response.ok) throw new Error(data.error || "Не удалось загрузить события");
        if (!cancelled) {
          setEvents(data.events || []);
          setNote(data.note || "");
          setError("");
          setPicked(null);
          setLoaded(params);
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "Не удалось загрузить события");
          setLoaded(params);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [params]);

  return (
    <div className="events-pane">
      <header className="topbar">
        <div className="brand">
          <strong>Афиша</strong>
          <span className="event-count">
            {loading
              ? "куда можно прийти"
              : `${events.length} на ${when === "today" ? "сегодня" : "завтра"}`}
          </span>
        </div>
        <label className="event-city">
          Город
          <select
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
      </header>

      <div className="quick-row">
        <button className={when === "today" ? "chip active" : "chip"} onClick={() => setWhen("today")}>
          Сегодня
        </button>
        <button className={when === "tomorrow" ? "chip active" : "chip"} onClick={() => setWhen("tomorrow")}>
          Завтра
        </button>
        <button className={freeOnly ? "chip active" : "chip"} onClick={() => setFreeOnly((value) => !value)}>
          Бесплатно
        </button>
        <input
          className="event-search"
          value={query}
          placeholder="Поиск по названию"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className="quick-row">
        <button
          className={!lane ? "chip active" : "chip"}
          onClick={() => {
            setLane(null);
            setGroup(null);
            setSub(null);
          }}
        >
          Все
        </button>
        {EVENT_TREE.map((item) => (
          <button
            key={item.id}
            className={lane === item.id ? "chip active" : "chip"}
            onClick={() => {
              setLane(item.id);
              setGroup(null);
              setSub(null);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {laneDef ? (
        <div className="quick-row sub-row">
          {laneDef.groups.map((item) => (
            <button
              key={item.id}
              className={group === item.id ? "chip active" : "chip"}
              onClick={() => {
                setGroup(item.id);
                setSub(null);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {groupDef ? (
        <div className="quick-row sub-row">
          {groupDef.subs.map((item) => (
            <button
              key={item.id}
              className={sub === item.id ? "chip active" : "chip"}
              onClick={() => setSub(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      <EventMap
        lat={selectedCity.lat}
        lon={selectedCity.lon}
        events={events}
        onPick={pickEvent}
        selectedId={picked?.id ?? null}
      />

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

      <div className="event-list">
        {loading ? <p className="empty">Собираю, куда можно прийти…</p> : null}
        {error ? <p className="empty error">{error}</p> : null}
        {!loading && !error && events.length === 0 ? (
          <p className="empty">На этот день и фильтр источники ничего не отдали.</p>
        ) : null}
        {note ? <p className="muted event-note">{note}</p> : null}
        {events.map((event) => (
          <button
            key={event.id}
            className="event-card"
            onClick={() => pickEvent(event)}
          >
            <span>
              {event.when} · {event.price}
            </span>
            <strong>{event.title}</strong>
            <em>
              {event.venue}
              {event.address ? ` · ${event.address}` : ""}
            </em>
            <small>{event.worth}</small>
          </button>
        ))}
        <p className="muted event-note">
          События:{" "}
          <a href="https://spontanno.space" target="_blank" rel="noreferrer">
            СПОНТАННО
          </a>
          . Собрания:{" "}
          <a href="https://reachout.kurtrasmussen.com/" target="_blank" rel="noreferrer">
            Reachout
          </a>
          . Площадки: OpenStreetMap. Билеты:{" "}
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
  );
}
