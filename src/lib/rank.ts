import { importance } from "./importance";
import type { ClusterCard, FeedFilters } from "./types";

/**
 * "smart" (the default): newest first; with categories chosen, stories whose headline is about them
 * go first, then by coverage, urgency and age. A summary mention alone ranks low.
 */
export function rankCards(cards: ClusterCard[], cats: string[], sort: FeedFilters["sort"], now: number): ClusterCard[] {
  const newest = (a: ClusterCard, b: ClusterCard) =>
    new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
  if (sort === "fresh" || (sort !== "important" && !cats.length)) return [...cards].sort(newest);
  const score = (card: ClusterCard) => {
    const relevance =
      sort === "important"
        ? 0
        : cats.reduce((sum, id) => sum + (card.titleCats?.includes(id) ? 6 : card.cats.includes(id) ? 1 : 0), 0);
    return relevance + importance(card, now);
  };
  const scores = new Map(cards.map((card) => [card, score(card)]));
  return spread([...cards].sort((a, b) => (scores.get(b) || 0) - (scores.get(a) || 0) || newest(a, b)));
}

/** No more than two stories of one publication in a row, when there is something else to show. */
function spread(cards: ClusterCard[]): ClusterCard[] {
  const rest = [...cards];
  const result: ClusterCard[] = [];
  const source = (card: ClusterCard) => (card.sources.length === 1 ? card.sources[0].id : "");
  while (rest.length) {
    const [a, b] = [result.at(-1), result.at(-2)];
    const tired = a && b && source(a) && source(a) === source(b) ? source(a) : "";
    const index = tired ? Math.max(0, rest.findIndex((card) => source(card) !== tired)) : 0;
    result.push(...rest.splice(index, 1));
  }
  return result;
}
