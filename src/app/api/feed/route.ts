import { buildCards, refreshFeeds } from "@/lib/pipeline";
import { listArticles } from "@/lib/db";
import type { Country, FeedFilters, Recency, Topic } from "@/lib/types";

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (listArticles().length === 0) {
    await refreshFeeds();
  }
  const filters: FeedFilters = {
    recency: (url.searchParams.get("recency") as Recency) || "today",
    customFrom: url.searchParams.get("from") || undefined,
    customTo: url.searchParams.get("to") || undefined,
    topics: split<Topic>(url.searchParams.get("topics")),
    countries: split<Country>(url.searchParams.get("countries")),
    sources: split<string>(url.searchParams.get("sources")),
    unreadOnly: url.searchParams.get("unread") === "1",
    multiOnly: url.searchParams.get("multi") === "1",
    attentionOnly: url.searchParams.get("attention") === "1",
    mode: (url.searchParams.get("mode") as FeedFilters["mode"]) || null,
    query: url.searchParams.get("q") || undefined,
    sort: url.searchParams.get("sort") === "important" ? "important" : "fresh",
  };
  return Response.json({ cards: buildCards(filters), total: listArticles().length });
}

function split<T extends string>(value: string | null): T[] {
  if (!value) return [];
  return value.split(",").filter(Boolean) as T[];
}
