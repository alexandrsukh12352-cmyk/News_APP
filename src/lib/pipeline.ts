import { fetchArticleImage } from "./article";
import { classify } from "./classify";
import { clusterArticles } from "./cluster";
import { classifyInterests } from "./interests";
import { platformJunk } from "./platform";
import { looksLikeOpinion } from "./saved";
import {
  listArticles,
  listSources,
  getSetting,
  pruneArticles,
  publicSettings,
  secretKey,
  setSetting,
  upsertArticle,
} from "./db";
import { safeImageUrl } from "./image-url";
import { loadFeed } from "./rss";
import { detectLanguage, hashId } from "./text";
import { translateToRussian } from "./ai";
import { buildMuteModel, isMuted, stemShare } from "./mute";
import { hiddenStories, learnHiddenEnabled } from "./taste";
import type { ArticleRecord, ClusterCard, FeedFilters, InterestId, SourceDef } from "./types";

let refreshing: Promise<RefreshResult> | null = null;
export type RefreshScope = "interests" | "platforms" | "all";

let refreshingScope: RefreshScope | null = null;

export interface RefreshResult {
  added: number;
  sources: { id: string; name: string; ok: boolean; count: number; error?: string }[];
  translated: number;
  translationError?: string;
}

export async function refreshFeeds(scope: RefreshScope = "all"): Promise<RefreshResult> {
  if (refreshing && (refreshingScope === "all" || refreshingScope === scope)) return refreshing;
  if (refreshing) await refreshing;
  refreshingScope = scope;
  refreshing = runRefresh(scope).finally(() => {
    refreshing = null;
    refreshingScope = null;
  });
  return refreshing;
}

const KEEP_DAYS = 21;

/** True when the shelf was last collected longer ago than the refresh interval, e.g. on the first open of the day. */
export async function feedIsStale(scope: RefreshScope): Promise<boolean> {
  const last = Number((await getSetting(`lastRefresh:${scope}`)) || "0");
  const minutes = Number((await getSetting("refreshMinutes")) || "20") || 20;
  return Date.now() - last > minutes * 60_000;
}

async function runRefresh(scope: RefreshScope): Promise<RefreshResult> {
  const sources = (await listSources()).filter((source) => {
    if (!source.enabled) return false;
    if (scope === "interests") return source.shelf === "interest";
    if (scope === "platforms") return source.shelf === "platform";
    return true;
  });
  const now = String(Date.now());
  for (const name of scope === "all" ? ["all", "interests", "platforms"] : [scope]) {
    await setSetting(`lastRefresh:${name}`, now);
  }
  await pruneArticles(KEEP_DAYS);
  const settings = await publicSettings();
  const existing = new Map((await listArticles()).map((article) => [article.id, article]));
  const report: RefreshResult["sources"] = [];
  let added = 0;

  const loaded = await mapLimit(sources, 12, async (source) => {
    try {
      try {
        return { source, items: await loadFeed(source.feedUrl, 6000) };
      } catch (error) {
        if (!source.fallbackUrl) throw error;
        return { source, items: await loadFeed(source.fallbackUrl, 6000) };
      }
    } catch (error) {
      return { source, error };
    }
  });

  for (const entry of loaded) {
    const source = entry.source;
    try {
      if (!entry.items) throw entry.error;
      const items = entry.items;
      let count = 0;
      for (const item of items.slice(0, 150)) {
        if (source.shelf === "platform" && platformJunk(item.title, item.summary)) continue;
        const id = hashId(`${source.id}|${item.url}`);
        const previous = existing.get(id);
        if (previous) {
          const imageUrl = safeImageUrl(item.imageUrl) || safeImageUrl(previous.imageUrl) || null;
          if (imageUrl && imageUrl !== previous.imageUrl) {
            previous.imageUrl = imageUrl;
            await upsertArticle(previous);
            existing.set(id, previous);
          }
          count += 1;
          continue;
        }
        const language = detectLanguage(`${item.title} ${item.summary}`);
        const marks = classify(`${item.title} ${item.summary}`);
        const article: ArticleRecord = {
          id,
          sourceId: source.id,
          sourceName: source.name,
          url: item.url,
          title: item.title,
          titleRu: language === "ru" ? item.title : null,
          summary: item.summary,
          summaryRu: language === "ru" ? item.summary : null,
          body: null,
          bodyRu: null,
          imageUrl: safeImageUrl(item.imageUrl),
          publishedAt: item.publishedAt,
          language,
          topics: marks.topics,
          tags: marks.tags,
          countries: marks.countries,
          modes: marks.modes,
          clusterId: id,
          attention: settings.attentionEnabled ? marks.attention : false,
          attentionReason: marks.attention ? "В тексте есть признаки острого или серьёзного события." : null,
          viewed: false,
          originHint: null,
          fetchedBody: false,
        };
        await upsertArticle(article);
        existing.set(id, article);
        added += 1;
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
  for (const article of clustered) {
    const previous = existing.get(article.id);
    if (previous && previous.clusterId === article.clusterId) continue;
    await upsertArticle(article);
  }

  void fillMissingImages(8);

  return { added, sources: report, translated: 0 };
}

async function fillMissingImages(limit: number) {
  const missing = (await listArticles())
    .filter((article) => !safeImageUrl(article.imageUrl))
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
    .slice(0, limit);
  await mapLimit(missing, 2, async (article) => {
    const imageUrl = await fetchArticleImage(article.url, 4000);
    if (!imageUrl) return;
    article.imageUrl = imageUrl;
    await upsertArticle(article);
  });
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

function needsTranslation(article: ArticleRecord): boolean {
  if (article.language === "ru") return false;
  if (!article.titleRu) return true;
  if (article.summary && !article.summaryRu) return true;
  return false;
}

export async function translatePending(limit = 12): Promise<{
  translated: number;
  pending: number;
  error: string;
}> {
  if (!(await secretKey())) {
    const pending = (await listArticles()).filter(needsTranslation).length;
    return { translated: 0, pending, error: "" };
  }

  const queue = (await listArticles()).filter(needsTranslation);
  let translated = 0;
  let error = "";
  const batch = queue.slice(0, limit);

  for (let index = 0; index < batch.length; index += 3) {
    const slice = batch.slice(index, index + 3);
    const results = await Promise.all(
      slice.map(async (article) => {
        try {
          if (!article.titleRu) article.titleRu = await translateToRussian(article.title);
          if (article.summary && !article.summaryRu) {
            article.summaryRu = await translateToRussian(article.summary);
          }
          await upsertArticle(article);
          return { ok: true, error: "" };
        } catch (caught) {
          return {
            ok: false,
            error: caught instanceof Error ? caught.message : "Перевод не получился",
          };
        }
      }),
    );
    for (const result of results) {
      if (result.ok) translated += 1;
      else if (!error) error = result.error;
    }
    if (error && translated === 0) break;
  }

  const pending = (await listArticles()).filter(needsTranslation).length;
  return { translated, pending, error };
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

function sourceShelf(source: SourceDef | undefined): "news" | "interest" | "platform" {
  if (source?.shelf === "interest") return "interest";
  if (source?.shelf === "platform") return "platform";
  return "news";
}

export async function buildCards(filters: FeedFilters): Promise<ClusterCard[]> {
  const sourceMap = new Map((await listSources()).map((source) => [source.id, source]));
  const shelf = filters.shelf === "interests" ? "interests" : "news";
  const lane = filters.lane === "platforms" ? "platforms" : "main";
  const attentionEnabled = (await getSetting("attentionEnabled")) !== "0";
  const savedView = filters.view === "bookmarks" || filters.view === "digest";
  const articles = (await listArticles()).filter((article) => {
    if (filters.view !== "bookmarks" && !inRecency(article.publishedAt, filters)) return false;
    if (filters.sources.length && !filters.sources.includes(article.sourceId)) return false;
    const source = sourceMap.get(article.sourceId);
    const title = article.titleRu || article.title;
    // Marks follow the current rules and the translated text, not what was stored on arrival.
    const marks = classify(`${title} ${article.summaryRu || article.summary}`);
    article.topics = marks.topics;
    article.countries = marks.countries;
    article.modes = marks.modes;
    article.tags = marks.tags;
    article.attention = attentionEnabled && marks.attention;
    const interestMarks = classifyInterests(title, source?.interests || []);
    const shelfName = sourceShelf(source);
    if (filters.view === "bookmarks") {
      if (!filters.savedIds?.includes(article.clusterId) && !filters.savedIds?.includes(article.id)) return false;
    } else {
      if (lane === "platforms") {
        if (shelfName !== "platform") return false;
        if (platformJunk(article.title, article.summary)) return false;
        if (shelf === "news" && source?.id === "dzen-culture") return false;
        if (shelf === "interests" && source?.id === "dzen-politics") return false;
      } else if (shelfName === "platform") {
        return false;
      }
      if (lane === "main" && shelf === "news" && shelfName === "interest") return false;
    }
    if (!savedView && shelf === "interests") {
      if (lane === "main" && !interestMarks.interests.length) return false;
      if (
        filters.interests?.length &&
        !interestMarks.interests.some((item) => filters.interests?.includes(item))
      ) {
        return false;
      }
      if (
        filters.interestSubs?.length &&
        !interestMarks.subs.some((item) => filters.interestSubs?.includes(item))
      ) {
        return false;
      }
    }
    if (!savedView && shelf === "news" && filters.topics.length && !article.topics.some((topic) => filters.topics.includes(topic))) {
      return false;
    }
    if (!savedView && shelf === "news" && filters.tags.length && !marks.tags.some((tag) => filters.tags.includes(tag))) {
      return false;
    }
    if (
      !savedView &&
      shelf === "news" &&
      filters.countries.length &&
      !article.countries.some((country) => filters.countries.includes(country))
    ) {
      return false;
    }
    if (!savedView && shelf === "news" && filters.mode && !marks.modes.includes(filters.mode)) return false;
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
  const stories = await hiddenStories();
  const hidden = new Set(stories.map((story) => story.id));
  const learning = stories.length > 0 && filters.view !== "bookmarks" && (await learnHiddenEnabled());
  const mute = learning ? buildMuteModel(stories) : null;
  const share = learning ? stemShare(articles.map((article) => article.titleRu || article.title)) : undefined;
  for (const [id, members] of groups) {
    // A cluster gets a new id when an earlier publication arrives, so members are checked too.
    if (hidden.has(id) || members.some((item) => hidden.has(item.id))) continue;
    const sorted = [...members].sort(
      (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
    );
    const lead = sorted.find((item) => item.imageUrl) || sorted[0];
    const viewed = members.every((item) => item.viewed);
    const multiSource = new Set(members.map((item) => item.sourceId)).size > 1;
    if (filters.unreadOnly && viewed) continue;
    if (filters.multiOnly && !multiSource) continue;
    if (filters.attentionOnly && !members.some((item) => item.attention)) continue;
    if (mute && isMuted(lead.titleRu || lead.title, mute, share)) continue;
    const interests = [
      ...new Set(
        members.flatMap((item) => {
          const itemSource = sourceMap.get(item.sourceId);
          return classifyInterests(item.titleRu || item.title, itemSource?.interests || []).interests;
        }),
      ),
    ] as InterestId[];
    const tagRank = ["theory", "ai", "space", "medicine", "physics", "biology", "industry", "engineering"];
    const tags = [
      ...new Set(
        members.flatMap((item) => item.tags || []),
      ),
    ].sort((a, b) => tagRank.indexOf(a) - tagRank.indexOf(b));
    const sources = [
      ...new Map(members.map((item) => [item.sourceId, { id: item.sourceId, name: item.sourceName }])).values(),
    ];
    cards.push({
      id,
      title: lead.titleRu || lead.title,
      titleOriginal: lead.title,
      summary: lead.summaryRu || lead.summary,
      imageUrl: safeImageUrl(lead.imageUrl),
      publishedAt: sorted[0].publishedAt,
      sources,
      articleIds: members.map((item) => item.id),
      topics: [...new Set(members.flatMap((item) => item.topics))],
      tags,
      interests,
      countries: [...new Set(members.flatMap((item) => item.countries))],
      modes: [...new Set(members.flatMap((item) => item.modes))],
      attention: members.some((item) => item.attention),
      viewed,
      translated: members.some((item) => item.language !== "ru" && Boolean(item.titleRu)),
      multiSource,
      hasOrigin: members.some((item) => Boolean(item.originHint)),
      language: lead.language,
      opinion: members.some((item) => looksLikeOpinion(`${item.titleRu || item.title} ${item.summaryRu || item.summary}`)),
    });
  }

  const newestFirst = (a: ClusterCard, b: ClusterCard) =>
    new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
  if (filters.sort === "important" || filters.view === "digest") {
    const now = Date.now();
    const scores = new Map(cards.map((card) => [card.id, importance(card, now)]));
    cards.sort((a, b) => (scores.get(b.id) || 0) - (scores.get(a.id) || 0) || newestFirst(a, b));
  } else {
    cards.sort(newestFirst);
  }

  if (filters.view === "digest") {
    const picked = cards.filter((card) => card.attention || card.multiSource);
    return (picked.length ? picked : cards).slice(0, 16);
  }
  return cards;
}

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
