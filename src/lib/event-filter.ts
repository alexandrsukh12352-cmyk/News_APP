import { eventNodes } from "./event-categories";
import type { DayEvent, EventQuery } from "./events";

export function applyEventFilters(events: DayEvent[], query: EventQuery): DayEvent[] {
  const wanted = query.nodes || [];
  return events.filter((event) => {
    if (wanted.length && !eventNodes(event).some((id) => wanted.includes(id))) return false;
    if (query.freeOnly && !event.free) return false;
    if (query.query) {
      const hay = `${event.title} ${event.venue} ${event.summary}`.toLowerCase();
      if (!hay.includes(query.query.toLowerCase())) return false;
    }
    return true;
  });
}
