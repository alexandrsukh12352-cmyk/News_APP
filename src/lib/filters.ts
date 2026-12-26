import { CATEGORY_BY_ID } from "./taxonomy";
import type { FeedFilters, Recency, SourceDef, Country } from "./types";

export const RECENCY: { id: Recency; label: string }[] = [
  { id: "hour", label: "Час" },
  { id: "today", label: "Сегодня" },
  { id: "3days", label: "3 дня" },
  { id: "week", label: "Неделя" },
  { id: "custom", label: "Свой период" },
];

export const COUNTRIES: { id: Country; label: string }[] = [
  { id: "world", label: "Мир" },
  { id: "russia", label: "Россия" },
  { id: "china", label: "Китай" },
  { id: "usa", label: "США" },
  { id: "ukraine", label: "Украина" },
  { id: "europe", label: "Европа" },
];

export const EMPTY_FILTERS: FeedFilters = {
  recency: "today",
  cats: [],
  countries: [],
  sources: [],
  unreadOnly: false,
  multiOnly: false,
  attentionOnly: false,
  shelf: "news",
  lane: "main",
  view: "feed",
};

export function defaultRecency(filters: FeedFilters): Recency {
  return filters.shelf === "interests" || filters.lane === "platforms" ? "week" : "today";
}

export function feedParams(filters: FeedFilters): URLSearchParams {
  const params = new URLSearchParams();
  params.set("recency", filters.recency);
  if (filters.customFrom) params.set("from", filters.customFrom);
  if (filters.customTo) params.set("to", filters.customTo);
  if (filters.cats.length) params.set("cats", filters.cats.join(","));
  if (filters.countries.length) params.set("countries", filters.countries.join(","));
  if (filters.sources.length) params.set("sources", filters.sources.join(","));
  if (filters.unreadOnly) params.set("unread", "1");
  if (filters.multiOnly) params.set("multi", "1");
  if (filters.attentionOnly) params.set("attention", "1");
  if (filters.shelf === "interests") params.set("shelf", "interests");
  if (filters.lane === "platforms") params.set("lane", "platforms");
  if (filters.view && filters.view !== "feed") params.set("view", filters.view);
  if (filters.sort) params.set("sort", filters.sort);
  return params;
}

/** Which controls make sense for what is on screen. */
export function filterProfile(filters: FeedFilters) {
  const view = filters.view || "feed";
  const feed = view === "feed";
  const news = feed && filters.shelf !== "interests";
  return {
    feed,
    recency: feed,
    countries: news,
    sources: feed || view === "bookmarks",
    unread: view !== "watch",
    multi: news && filters.lane !== "platforms",
    attention: news,
    watchKind: view === "watch",
  };
}

export function sourcesForFilter(sources: SourceDef[], filters: FeedFilters): SourceDef[] {
  return sources.filter((source) => {
    if (filters.view === "bookmarks") return true;
    if (filters.lane === "platforms") {
      if (source.shelf !== "platform") return false;
      if (filters.shelf === "interests") return source.id !== "dzen-politics";
      return source.id !== "dzen-culture";
    }
    if (filters.shelf === "interests") return source.shelf === "interest" || Boolean(source.interests?.length);
    return source.shelf !== "interest" && source.shelf !== "platform";
  });
}

/** Adding a category drops its parents and children: the newest choice is the one meant. */
export function toggleCategory(cats: string[], id: string): string[] {
  if (cats.includes(id)) return cats.filter((item) => item !== id);
  return [...cats.filter((item) => !item.startsWith(`${id}.`) && !id.startsWith(`${item}.`)), id];
}

/** Filters that are on and not visible in the topic row, each with the patch that removes it. */
export function activeFilters(filters: FeedFilters, sources: SourceDef[]): { label: string; clear: Partial<FeedFilters> }[] {
  const profile = filterProfile(filters);
  const found: { label: string; clear: Partial<FeedFilters> }[] = [];
  const labels = <T extends string>(ids: T[], list: { id: T; label: string }[]) =>
    ids.map((id) => list.find((item) => item.id === id)?.label || id).join(", ");
  if (profile.feed && filters.cats.length > 1) {
    for (const id of filters.cats) {
      found.push({ label: CATEGORY_BY_ID.get(id)?.label || id, clear: { cats: filters.cats.filter((item) => item !== id) } });
    }
  }
  if (profile.feed && filters.lane === "platforms") {
    found.push({ label: "Площадки", clear: { lane: "main", recency: defaultRecency({ ...filters, lane: "main" }) } });
  }
  if (profile.recency && filters.recency !== defaultRecency(filters)) {
    found.push({ label: labels([filters.recency], RECENCY), clear: { recency: defaultRecency(filters) } });
  }
  if (profile.countries && filters.countries.length) {
    found.push({ label: labels(filters.countries, COUNTRIES), clear: { countries: [] } });
  }
  if (profile.sources && filters.sources.length) {
    const names = filters.sources.map((id) => sources.find((source) => source.id === id)?.name || id);
    found.push({ label: names.length > 2 ? `Источники: ${names.length}` : names.join(", "), clear: { sources: [] } });
  }
  if (profile.unread && filters.unreadOnly) found.push({ label: "Непросмотренные", clear: { unreadOnly: false } });
  if (profile.multi && filters.multiOnly) found.push({ label: "Несколько изданий", clear: { multiOnly: false } });
  if (profile.attention && filters.attentionOnly) {
    found.push({ label: "Обратите внимание", clear: { attentionOnly: false } });
  }
  if (profile.feed && filters.sort && filters.sort !== "smart") {
    found.push({ label: filters.sort === "important" ? "Сначала важное" : "Сначала новое", clear: { sort: "smart" } });
  }
  if (profile.watchKind && filters.watchKind) {
    found.push({ label: filters.watchKind === "story" ? "Сюжеты" : "Темы", clear: { watchKind: null } });
  }
  return found;
}

export function sameFilters(a: FeedFilters, b: FeedFilters): boolean {
  return feedParams(a).toString() === feedParams(b).toString();
}
