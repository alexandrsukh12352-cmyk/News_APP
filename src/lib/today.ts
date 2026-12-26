import { INTEREST_LABELS } from "./interests";
import { importance } from "./importance";
import type { ClusterCard, InterestId } from "./types";

export type TodayItem = { card: ClusterCard; reason: string };

export const TODAY_SIZE = 7;
/** Places kept for the reader's own interests, in this order. */
const OWN: InterestId[] = ["data", "music"];

export function plural(count: number, one: string, few: string, many: string): string {
  const tail = count % 100;
  const last = count % 10;
  if (tail > 10 && tail < 20) return many;
  return last === 1 ? one : last > 1 && last < 5 ? few : many;
}

export function reasonFor(card: ClusterCard, own?: InterestId): string {
  if (own) return `из ваших интересов: ${INTEREST_LABELS[own]}`;
  const parts: string[] = [];
  const count = card.sources.length;
  if (count > 1) parts.push(`пишут ${count} ${plural(count, "издание", "издания", "изданий")}`);
  if (card.attention) parts.push("срочное");
  return parts.join(", ") || "свежее";
}

/** A short list with an end: the most covered and urgent news, plus one story per own interest. */
export function pickToday(news: ClusterCard[], interests: ClusterCard[], now: number): TodayItem[] {
  const own: TodayItem[] = OWN.flatMap((id) => {
    const card = interests.find((item) => !item.viewed && item.interests.includes(id));
    return card ? [{ card, reason: reasonFor(card, id) }] : [];
  });
  const main = news
    .filter((card) => !card.opinion)
    .map((card) => ({ card, score: importance(card, now) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, TODAY_SIZE - own.length)
    .map(({ card }) => ({ card, reason: reasonFor(card) }));
  return [...main, ...own];
}
