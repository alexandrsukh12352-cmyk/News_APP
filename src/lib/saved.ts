import { jaccard, tokens } from "./text";
import type { ArticleRecord, WatchKind, WatchRecord, WatchUpdate } from "./types";

const OPINION = [
  "мнение",
  "колонка",
  "редакционн",
  "комментарий",
  "авторский взгляд",
  "opinion",
  "editorial",
  "op-ed",
  "op ed",
];

export function looksLikeOpinion(text: string): boolean {
  const hay = ` ${text.toLowerCase()} `;
  return OPINION.some((word) => hay.includes(word));
}

export function watchTokens(title: string, kind: WatchKind): string[] {
  const words = tokens(title).filter((word) => word.length >= (kind === "topic" ? 4 : 5));
  return [...new Set(words)].slice(0, kind === "topic" ? 8 : 10);
}

function articleText(article: ArticleRecord): string {
  return `${article.titleRu || article.title} ${article.summaryRu || article.summary}`;
}

export function articleMatchesWatch(article: ArticleRecord, watch: WatchRecord): boolean {
  if (watch.cardId && (article.clusterId === watch.cardId || article.id === watch.cardId)) return true;
  const hay = tokens(articleText(article));
  if (!watch.tokens.length || !hay.length) return false;
  const shared = watch.tokens.filter((token) => hay.includes(token));
  if (watch.kind === "topic") return shared.length >= Math.min(2, watch.tokens.length);
  return shared.length >= 3 || jaccard(watch.tokens, hay) >= 0.34;
}

export function updatesForWatch(articles: ArticleRecord[], watch: WatchRecord): WatchUpdate[] {
  const started = new Date(watch.createdAt).getTime() - 6 * 60 * 60 * 1000;
  const seen = new Set<string>();
  return articles
    .filter((article) => articleMatchesWatch(article, watch))
    .filter((article) => new Date(article.publishedAt).getTime() >= started)
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
    .filter((article) => {
      const key = `${article.sourceId}|${article.titleRu || article.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 24)
    .map((article) => ({
      id: article.clusterId || article.id,
      title: article.titleRu || article.title,
      sourceName: article.sourceName,
      publishedAt: article.publishedAt,
      summary: (article.summaryRu || article.summary || "").slice(0, 220),
    }));
}
