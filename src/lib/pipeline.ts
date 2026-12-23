import { classify } from "./classify";
import { clusterArticles } from "./cluster";
import {
  getArticle,
  listArticles,
  listSources,
  publicSettings,
  secretKey,
  upsertArticle,
} from "./db";
import { loadFeed } from "./rss";
import { detectLanguage, hashId } from "./text";
import { translateToRussian } from "./ai";
import type { ArticleRecord, ClusterCard, FeedFilters } from "./types";

let refreshing: Promise<RefreshResult> | null = null;

export interface RefreshResult {
  added: number;
  sources: { id: string; name: string; ok: boolean; count: number; error?: string }[];
  translated: number;
}

export async function refreshFeeds(): Promise<RefreshResult> {
  if (refreshing) return refreshing;
  refreshing = runRefresh().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function runRefresh(): Promise<RefreshResult> {
  const sources = (await listSources()).filter((source) => source.enabled);
  const existing = new Map((await listArticles()).map((article) => [article.id, article]));
  const report: RefreshResult["sources"] = [];
  let added = 0;

  for (const source of sources) {
    try {
      let items;
      try {
        items = await loadFeed(source.feedUrl);
      } catch (error) {
        if (!source.fallbackUrl) throw error;
        items = await loadFeed(source.fallbackUrl);
      }
      let count = 0;
      for (const item of items.slice(0, 40)) {
        const id = hashId(`${source.id}|${item.url}`);
        const previous = existing.get(id) ?? (await getArticle(id));
        const language = detectLanguage(`${item.title} ${item.summary}`);
        const marks = classify(`${item.title} ${item.summary}`);
        const article: ArticleRecord = {
          id,
          sourceId: source.id,
          sourceName: source.name,
          url: item.url,
          title: item.title,
          titleRu: previous?.titleRu ?? (language === "ru" ? item.title : null),
          summary: item.summary,
          summaryRu:
            previous?.summaryRu ?? (language === "ru" ? item.summary : null),
          body: previous?.body ?? null,
          bodyRu: previous?.bodyRu ?? null,
          imageUrl: item.imageUrl || previous?.imageUrl || null,
          publishedAt: item.publishedAt,
          language,
          topics: marks.topics,
          countries: marks.countries,
          modes: marks.modes,
          clusterId: previous?.clusterId ?? id,
          attention: (await publicSettings()).attentionEnabled ? marks.attention : false,
          attentionReason: marks.attention ? "В тексте есть признаки острого или серьёзного события." : null,
          viewed: previous?.viewed ?? false,
          originHint: previous?.originHint ?? null,
          fetchedBody: previous?.fetchedBody ?? false,
        };
        await upsertArticle(article);
        existing.set(id, article);
        if (!previous) added += 1;
        count += 1;
      }
      report.push({ id: source.id, name: source.name, ok: true, count });
    } catch (error) {
      report.push({
        id: source.id,
        name: source.name,
        ok: false,
        count: 0,
        error: error instanceof Error ? error.message : "Не удалось прочитать ленту",
      });
    }
  }

  const clustered = clusterArticles(await listArticles());
  for (const article of clustered) await upsertArticle(article);

  let translated = 0;
  if (await secretKey()) {
    const pending = (await listArticles())
      .filter((article) => article.language !== "ru" && !article.titleRu)
      .slice(0, 12);
    for (const article of pending) {
      try {
        article.titleRu = await translateToRussian(article.title);
        if (article.summary) {
          article.summaryRu = await translateToRussian(article.summary);
        }
        await upsertArticle(article);
        translated += 1;
      } catch {
        break;
      }
    }
  }

  return { added, sources: report, translated };
}

function inRecency(iso: string, filters: FeedFilters): boolean {
  const time = new Date(iso).getTime();
  const now = Date.now();
  if (filters.recency === "hour") return now - time <= 60 * 60 * 1000;
  if (filters.recency === "today") {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return time >= start.getTime();
  }
  if (filters.recency === "3days") return now - time <= 3 * 24 * 60 * 60 * 1000;
  if (filters.recency === "week") return now - time <= 7 * 24 * 60 * 60 * 1000;
  if (filters.recency === "custom") {
    const from = filters.customFrom ? new Date(filters.customFrom).getTime() : 0;
    const to = filters.customTo ? new Date(filters.customTo).getTime() : now;
    return time >= from && time <= to;
  }
  return true;
}

export async function buildCards(filters: FeedFilters): Promise<ClusterCard[]> {
  const articles = (await listArticles()).filter((article) => {
    if (!inRecency(article.publishedAt, filters)) return false;
    if (filters.sources.length && !filters.sources.includes(article.sourceId)) return false;
    if (filters.topics.length && !article.topics.some((topic) => filters.topics.includes(topic))) {
      return false;
    }
    if (
      filters.countries.length &&
      !article.countries.some((country) => filters.countries.includes(country))
    ) {
      return false;
    }
    if (filters.mode && !article.modes.includes(filters.mode)) return false;
    if (filters.query) {
      const hay = `${article.title} ${article.titleRu || ""} ${article.summary}`.toLowerCase();
      if (!hay.includes(filters.query.toLowerCase())) return false;
    }
    return true;
  });

  const groups = new Map<string, ArticleRecord[]>();
  for (const article of articles) {
    const list = groups.get(article.clusterId) ?? [];
    list.push(article);
    groups.set(article.clusterId, list);
  }

  const cards: ClusterCard[] = [];
  for (const [id, members] of groups) {
    const sorted = [...members].sort(
      (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
    );
    const lead = sorted.find((item) => item.imageUrl) || sorted[0];
    const viewed = members.every((item) => item.viewed);
    const multiSource = new Set(members.map((item) => item.sourceId)).size > 1;
    if (filters.unreadOnly && viewed) continue;
    if (filters.multiOnly && !multiSource) continue;
    if (filters.attentionOnly && !members.some((item) => item.attention)) continue;
    const sources = [
      ...new Map(members.map((item) => [item.sourceId, { id: item.sourceId, name: item.sourceName }])).values(),
    ];
    cards.push({
      id,
      title: lead.titleRu || lead.title,
      titleOriginal: lead.title,
      summary: lead.summaryRu || lead.summary,
      imageUrl: lead.imageUrl,
      publishedAt: sorted[0].publishedAt,
      sources,
      articleIds: members.map((item) => item.id),
      topics: [...new Set(members.flatMap((item) => item.topics))],
      countries: [...new Set(members.flatMap((item) => item.countries))],
      modes: [...new Set(members.flatMap((item) => item.modes))],
      attention: members.some((item) => item.attention),
      viewed,
      translated: members.some((item) => item.language !== "ru" && Boolean(item.titleRu)),
      multiSource,
      hasOrigin: members.some((item) => Boolean(item.originHint)),
      language: lead.language,
    });
  }

  cards.sort((a, b) => {
    if (filters.sort === "important") {
      const score = (card: ClusterCard) =>
        (card.attention ? 4 : 0) + (card.multiSource ? 3 : 0) + (card.viewed ? 0 : 1);
      const diff = score(b) - score(a);
      if (diff) return diff;
    }
    return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
  });

  return cards;
}
