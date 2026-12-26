import type { ClusterCard } from "./types";

/** Coverage matters most, then urgency; a story loses a point every six hours. */
export function importance(card: ClusterCard, now: number): number {
  const hours = Math.max(0, (now - new Date(card.publishedAt).getTime()) / 3_600_000);
  return (
    Math.min(card.sources.length - 1, 5) * 2 +
    (card.attention ? 3 : 0) +
    (card.viewed ? 0 : 1) -
    (card.opinion ? 2 : 0) -
    hours / 6
  );
}
