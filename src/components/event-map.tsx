"use client";

import { useEffect, useRef } from "react";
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

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let map: import("leaflet").Map | null = null;
    let cancelled = false;

    void import("leaflet").then((leaflet) => {
      if (cancelled || !host.current) return;
      map = leaflet.map(host.current, { zoomControl: true, attributionControl: true }).setView([lat, lon], 12);
      mapRef.current = map;
      leaflet
        .tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap",
          maxZoom: 18,
        })
        .addTo(map);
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
    });

    return () => {
      cancelled = true;
      mapRef.current = null;
      map?.remove();
    };
  }, [lat, lon, events, onPick]);

  useEffect(() => {
    if (!selectedId) mapRef.current?.closePopup();
  }, [selectedId]);

  return <div ref={host} className="event-map" />;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
