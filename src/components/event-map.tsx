"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { DayEvent } from "@/lib/events";

const TILE = 256;
const MIN_ZOOM = 3;
const MAX_ZOOM = 18;

type Size = { width: number; height: number };

export function EventMap({
  lat,
  lon,
  events,
  onPick,
  selectedId,
}: {
  lat: number;
  lon: number;
  events: DayEvent[];
  onPick: (event: DayEvent | null) => void;
  selectedId: string | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const [size, setSize] = useState<Size>({ width: 320, height: 240 });
  const [provider, setProvider] = useState<"yandex" | "osm">("osm");
  const [forceOsm, setForceOsm] = useState(false);
  const [manual, setManual] = useState<{ lat: number; lon: number; zoom: number; panX: number; panY: number } | null>(null);
  const points = useMemo(
    () => events.filter((event) => event.lat != null && event.lon != null && nearCity(lat, lon, event.lat, event.lon)),
    [events, lat, lon],
  );
  const fitted = useMemo(() => ({ lat, lon, zoom: 12 }), [lat, lon]);
  const fittedRef = useRef(fitted);
  const view = useMemo(() => manual ?? { ...fitted, panX: 0, panY: 0 }, [manual, fitted]);
  const selected = selectedId ? events.find((event) => event.id === selectedId) ?? null : null;
  const useYandex = provider === "yandex" && !forceOsm;
  const tiles = useMemo(() => visibleTiles(view, size), [view, size]);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    fittedRef.current = fitted;
    const update = () => {
      const width = node.clientWidth || 320;
      const height = node.clientHeight || 240;
      setSize((current) => (current.width === width && current.height === height ? current : { width, height }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    const onWheelNative = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      setManual((current) => {
        const base = current ?? { ...fittedRef.current, panX: 0, panY: 0 };
        return { ...base, zoom: clampZoom(base.zoom + (event.deltaY > 0 ? -1 : 1)) };
      });
    };
    node.addEventListener("wheel", onWheelNative, { passive: false });
    return () => {
      observer.disconnect();
      node.removeEventListener("wheel", onWheelNative);
    };
  }, [fitted]);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/map-config")
      .then((response) => response.json())
      .then((config: { provider?: string }) => {
        if (!cancelled) setProvider(config.provider === "yandex" ? "yandex" : "osm");
      })
      .catch(() => {
        if (!cancelled) setProvider("osm");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const viewKey = `${lat}:${lon}:${events.map((event) => event.id).join(",")}`;
  const [seenKey, setSeenKey] = useState(viewKey);
  if (seenKey !== viewKey) {
    setSeenKey(viewKey);
    setManual(null);
  }

  const openHref = `https://yandex.ru/maps/?ll=${lon},${lat}&z=12`;

  function markYandexFailed() {
    setForceOsm(true);
  }

  function beginDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, a")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      const [first, second] = [...pointers.current.values()];
      pinch.current = { distance: distance(first, second), zoom: view.zoom };
      drag.current = null;
      return;
    }
    drag.current = { x: event.clientX, y: event.clientY, panX: view.panX, panY: view.panY };
  }

  function moveDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [first, second] = [...pointers.current.values()];
      const next = pinch.current.distance > 0 ? pinch.current.zoom + Math.log2(distance(first, second) / pinch.current.distance) : view.zoom;
      setManual({ ...view, zoom: clampZoom(next) });
      return;
    }
    if (!drag.current) return;
    setManual({
      ...view,
      panX: drag.current.panX + event.clientX - drag.current.x,
      panY: drag.current.panY + event.clientY - drag.current.y,
    });
  }

  function endDrag(event: ReactPointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) drag.current = null;
  }

  function zoomBy(delta: number) {
    setManual({ ...view, zoom: clampZoom(view.zoom + delta) });
  }

  return (
    <div className="event-map-wrap">
      <div
        ref={host}
        className="event-map"
        onPointerDown={beginDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {tiles.map((tile) => (
          <MapTile
            key={`${useYandex ? "y" : "o"}-${tile.z}-${tile.x}-${tile.y}`}
            tile={tile}
            yandex={useYandex}
            onFail={markYandexFailed}
          />
        ))}
        {points.map((event) => {
          const spot = project(event.lat as number, event.lon as number, view.zoom);
          const origin = project(view.lat, view.lon, view.zoom);
          const left = size.width / 2 + (spot.x - origin.x) + view.panX;
          const top = size.height / 2 + (spot.y - origin.y) + view.panY;
          if (left < -16 || top < -16 || left > size.width + 16 || top > size.height + 16) return null;
          return (
            <button
              key={event.id}
              type="button"
              className={selectedId === event.id ? "event-map-marker active" : "event-map-marker"}
              style={{
                left,
                top,
                background: event.kind === "meeting" ? "#8a5a4a" : event.kind === "place" ? "#3f6b4e" : "#c46b3a",
              }}
              aria-label={event.title}
              onClick={() => onPick(event)}
            />
          );
        })}
        {selected && selected.lat != null && selected.lon != null ? (
          <MapPopup event={selected} view={view} size={size} />
        ) : null}
        <div className="event-map-zoom">
          <button type="button" onClick={() => zoomBy(1)} aria-label="Приблизить">
            +
          </button>
          <button type="button" onClick={() => zoomBy(-1)} aria-label="Отдалить">
            −
          </button>
        </div>
        <p className="event-map-attr">
          {useYandex ? (
            <>
              ©{" "}
              <a href="https://yandex.ru/maps/" target="_blank" rel="noreferrer">
                Яндекс
              </a>
              {" · "}
              <a href="https://yandex.ru/legal/maps_termsofuse/" target="_blank" rel="noreferrer">
                Условия использования
              </a>
            </>
          ) : (
            <>© OpenStreetMap</>
          )}
        </p>
      </div>
      {useYandex ? (
        <>
          <a className="map-yandex-logo" href="https://yandex.ru/maps/" target="_blank" rel="noreferrer">
            <img src="/yandex-logo-ru.png" alt="Яндекс Карты" />
          </a>
          <a className="map-yandex-open" href={openHref} target="_blank" rel="noreferrer">
            Открыть в Картах
          </a>
        </>
      ) : null}
    </div>
  );
}

function MapTile({
  tile,
  yandex,
  onFail,
}: {
  tile: { z: number; x: number; y: number; left: number; top: number };
  yandex: boolean;
  onFail: () => void;
}) {
  const [src, setSrc] = useState("");
  const failRef = useRef(onFail);

  useEffect(() => {
    failRef.current = onFail;
  }, [onFail]);

  useEffect(() => {
    if (!yandex) return;
    let objectUrl = "";
    let cancelled = false;
    void fetch(`/api/map-tile?z=${tile.z}&x=${tile.x}&y=${tile.y}`)
      .then(async (response) => {
        if (!response.ok) throw new Error("tile");
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        if (!cancelled) setSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) failRef.current();
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [tile.z, tile.x, tile.y, yandex]);

  const image = yandex ? src : osmUrl(tile);


  if (!image) return <span className="event-map-tile pending" style={{ left: tile.left, top: tile.top }} />;
  return <img className="event-map-tile" src={image} alt="" draggable={false} style={{ left: tile.left, top: tile.top }} />;
}

function MapPopup({
  event,
  view,
  size,
}: {
  event: DayEvent;
  view: { lat: number; lon: number; zoom: number; panX: number; panY: number };
  size: Size;
}) {
  const spot = project(event.lat as number, event.lon as number, view.zoom);
  const origin = project(view.lat, view.lon, view.zoom);
  const left = Math.min(size.width - 116, Math.max(116, size.width / 2 + (spot.x - origin.x) + view.panX));
  const markerTop = size.height / 2 + (spot.y - origin.y) + view.panY;
  const below = markerTop < 92;
  return (
    <div className={below ? "event-map-popup below" : "event-map-popup"} style={{ left, top: markerTop }}>
      <strong>{event.title}</strong>
      <span>
        {event.when} · {event.price}
      </span>
      <span>{event.summary.slice(0, 180)}</span>
    </div>
  );
}

function visibleTiles(
  view: { lat: number; lon: number; zoom: number; panX: number; panY: number },
  size: Size,
) {
  const zoom = Math.round(view.zoom);
  const origin = project(view.lat, view.lon, zoom);
  const left = origin.x - size.width / 2 - view.panX;
  const top = origin.y - size.height / 2 - view.panY;
  const minX = Math.floor(left / TILE) - 1;
  const maxX = Math.floor((left + size.width) / TILE) + 1;
  const minY = Math.floor(top / TILE) - 1;
  const maxY = Math.floor((top + size.height) / TILE) + 1;
  const span = 2 ** zoom;
  const tiles: Array<{ z: number; x: number; y: number; left: number; top: number }> = [];
  for (let x = minX; x <= maxX; x += 1) {
    for (let y = minY; y <= maxY; y += 1) {
      if (y < 0 || y >= span) continue;
      const wrapped = ((x % span) + span) % span;
      tiles.push({
        z: zoom,
        x: wrapped,
        y,
        left: x * TILE - left,
        top: y * TILE - top,
      });
    }
  }
  return tiles;
}

function nearCity(cityLat: number, cityLon: number, lat: number, lon: number) {
  const km = Math.hypot((lat - cityLat) * 111, (lon - cityLon) * 111 * Math.cos((cityLat * Math.PI) / 180));
  return km <= 45;
}

function project(lat: number, lon: number, zoom: number) {
  const scale = TILE * 2 ** zoom;
  const sin = Math.sin((Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

function osmUrl(tile: { z: number; x: number; y: number }) {
  return `https://tile.openstreetmap.org/${tile.z}/${tile.x}/${tile.y}.png`;
}

function clampZoom(zoom: number) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(zoom)));
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
