"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { DayEvent } from "@/lib/events";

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
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const [yandex, setYandex] = useState(false);
  const [forceOsm, setForceOsm] = useState(false);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let map: import("leaflet").Map | null = null;
    let cancelled = false;

    void Promise.all([import("leaflet"), fetch("/api/map-config").then((response) => response.json())])
      .then(([leaflet, config]) => {
        if (cancelled || !host.current) return;
        const useYandex = !forceOsm && (config as { provider?: string }).provider === "yandex";
        setYandex(useYandex);
        map = leaflet.map(host.current, { zoomControl: true, attributionControl: true }).setView([lat, lon], 12);
        mapRef.current = map;
        if (useYandex) {
          yandexLayer(leaflet, () => setForceOsm(true)).addTo(map);
        } else {
          leaflet
            .tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
              attribution: "&copy; OpenStreetMap",
              maxZoom: 18,
            })
            .addTo(map);
        }
        const points = events.filter((event) => event.lat != null && event.lon != null);
        for (const event of points) {
          const marker = leaflet.circleMarker([event.lat as number, event.lon as number], {
            radius: 7,
            color: "#5c4634",
            fillColor: event.kind === "meeting" ? "#8a5a4a" : event.kind === "place" ? "#3f6b4e" : "#c46b3a",
            fillOpacity: 0.9,
            weight: 1,
          });
          marker.bindPopup(
            `<strong>${escapeHtml(event.title)}</strong><br>${escapeHtml(event.when)}<br>${escapeHtml(event.price)}<br>${escapeHtml(event.summary).slice(0, 180)}`,
            { maxWidth: 220, autoPan: true },
          );
          marker.on("click", () => onPick(event));
          marker.addTo(map);
        }
        map.invalidateSize();
        if (points.length) {
          const bounds = leaflet.latLngBounds(points.map((event) => [event.lat as number, event.lon as number]));
          map.fitBounds(bounds.pad(0.15));
        }
      })
      .catch(() => {
        if (!cancelled) setYandex(false);
      });

    return () => {
      cancelled = true;
      mapRef.current = null;
      map?.remove();
    };
  }, [lat, lon, events, onPick, forceOsm]);

  useEffect(() => {
    if (!selectedId) mapRef.current?.closePopup();
  }, [selectedId]);

  const openHref = `https://yandex.ru/maps/?ll=${lon},${lat}&z=12`;

  return (
    <div className="event-map-wrap">
      <div ref={host} className="event-map" />
      {yandex ? (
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

function yandexLayer(leaflet: typeof import("leaflet"), onFail: () => void) {
  const Layer = leaflet.TileLayer.extend({
    createTile(coords: import("leaflet").Coords, done: import("leaflet").DoneCallback) {
      const tile = document.createElement("img");
      tile.alt = "";
      const url = this.getTileUrl(coords);
      void fetch(url)
        .then(async (response) => {
          if (!response.ok) throw new Error("tile");
          const blob = await response.blob();
          tile.onload = () => {
            URL.revokeObjectURL(tile.src);
            done(undefined, tile);
          };
          tile.onerror = () => done(new Error("tile"), tile);
          tile.src = URL.createObjectURL(blob);
        })
        .catch((error: unknown) => {
          onFail();
          done(error instanceof Error ? error : new Error("tile"), tile);
        });
      return tile;
    },
  });
  const TileLayerWithUrl = Layer as unknown as new (
    url: string,
    options: import("leaflet").TileLayerOptions,
  ) => import("leaflet").TileLayer;
  return new TileLayerWithUrl("/api/map-tile?z={z}&x={x}&y={y}", {
    attribution:
      '&copy; <a href="https://yandex.ru/maps/" target="_blank" rel="noreferrer">Яндекс</a> · <a href="https://yandex.ru/legal/maps_termsofuse/" target="_blank" rel="noreferrer">Условия использования</a>',
    maxZoom: 18,
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
