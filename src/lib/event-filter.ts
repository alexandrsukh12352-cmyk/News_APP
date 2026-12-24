import { subsFor } from "./event-tree";
import type { DayEvent, EventQuery } from "./events";

export function applyEventFilters(events: DayEvent[], query: EventQuery): DayEvent[] {
  const wanted = new Set(query.sub ? [query.sub] : subsFor(query.lane, query.group));
  return events.filter((event) => {
    if ((query.lane || query.group || query.sub) && !wanted.has(event.sub)) return false;
    if (query.freeOnly && !event.free) return false;
    if (query.query) {
      const hay = `${event.title} ${event.venue} ${event.summary}`.toLowerCase();
      if (!hay.includes(query.query.toLowerCase())) return false;
    }
    return true;
  });
}
