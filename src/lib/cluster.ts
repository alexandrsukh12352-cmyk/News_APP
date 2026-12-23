import type { ArticleRecord } from "./types";
import { jaccard, tokens } from "./text";

const WINDOW_MS = 36 * 60 * 60 * 1000;
const SAME_SOURCE_WINDOW_MS = 18 * 60 * 60 * 1000;
const COMMON = new Set([
  "путин",
  "путина",
  "президент",
  "вручил",
  "вручила",
  "звезда",
  "звезду",
  "героя",
  "героев",
  "труда",
  "медаль",
  "медали",
  "золотые",
  "россии",
  "заявил",
  "заявила",
  "сообщил",
  "сообщила",
]);

function distinctiveShare(left: string[], right: string[]) {
  return left.some((token) => token.length >= 5 && !COMMON.has(token) && right.includes(token));
}

export function clusterArticles(articles: ArticleRecord[]): ArticleRecord[] {
  const parent = articles.map((_, index) => index);

  function find(index: number): number {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  }

  function union(a: number, b: number) {
    const pa = find(a);
    const pb = find(b);
    if (pa !== pb) parent[pb] = pa;
  }

  const prepared = articles.map((article) => ({
    article,
    tokens: tokens(`${article.titleRu || article.title} ${article.title}`),
    time: new Date(article.publishedAt).getTime(),
  }));

  for (let i = 0; i < prepared.length; i += 1) {
    for (let j = i + 1; j < prepared.length; j += 1) {
      const sameSource = prepared[i].article.sourceId === prepared[j].article.sourceId;
      const gap = Math.abs(prepared[i].time - prepared[j].time);
      if (gap > (sameSource ? SAME_SOURCE_WINDOW_MS : WINDOW_MS)) continue;
      const score = jaccard(prepared[i].tokens, prepared[j].tokens);
      const shared = prepared[i].tokens.filter((token) =>
        prepared[j].tokens.includes(token),
      ).length;
      if (!distinctiveShare(prepared[i].tokens, prepared[j].tokens)) continue;
      if (sameSource) {
        if (score >= 0.62 || (shared >= 4 && score >= 0.45)) union(i, j);
        continue;
      }
      if (score >= 0.34 || (shared >= 3 && score >= 0.22)) union(i, j);
    }
  }

  const groups = new Map<number, number[]>();
  prepared.forEach((_, index) => {
    const root = find(index);
    const list = groups.get(root) ?? [];
    list.push(index);
    groups.set(root, list);
  });

  for (const indexes of groups.values()) {
    const members = indexes.map((index) => prepared[index].article);
    const earliest = [...members].sort(
      (a, b) =>
        new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime(),
    )[0];
    const clusterId = earliest.id;
    for (const member of members) {
      member.clusterId = clusterId;
      member.originHint = originHint(member, earliest, members.length);
    }
  }

  return articles;
}

export function collapseBySource(articles: ArticleRecord[]): ArticleRecord[] {
  const groups = new Map<string, ArticleRecord[]>();
  for (const article of articles) {
    const list = groups.get(article.sourceId) ?? [];
    list.push(article);
    groups.set(article.sourceId, list);
  }
  return [...groups.values()].map((list) => {
    return [...list].sort((a, b) => articleWeight(b) - articleWeight(a))[0];
  });
}

function articleWeight(article: ArticleRecord) {
  return (article.bodyRu || article.body || "").length * 4 + (article.summaryRu || article.summary || "").length;
}

function originHint(
  article: ArticleRecord,
  earliest: ArticleRecord,
  size: number,
): string | null {
  const text = `${article.title} ${article.summary} ${article.body || ""}`.toLowerCase();
  const cited = text.match(
    /(?:по данным|according to)\s+([A-ZА-ЯЁ][^.,;:]{2,50})/,
  );
  if (article.id === earliest.id && size > 1) {
    return `Самая ранняя публикация в этой подборке: ${earliest.sourceName}.`;
  }
  if (cited) {
    return `В тексте есть отсылка к источнику: ${cited[1].trim()}. Ближайшая найденная публикация: ${earliest.sourceName}.`;
  }
  if (size > 1) {
    return `Ближайший найденный источник: ${earliest.sourceName}. Это самая ранняя из собранных публикаций, а не доказанный первоисточник.`;
  }
  return null;
}

export function differenceNotes(articles: ArticleRecord[]): string {
  if (articles.length < 2) {
    return "Эта новость пока есть только в одном издании из подключённых.";
  }
  const lines = articles.map((article) => {
    const title = article.titleRu || article.title;
    const summary = article.summaryRu || article.summary || "краткого описания нет";
    return `${article.sourceName}: ${title}. ${summary}`;
  });
  const titles = new Set(articles.map((article) => (article.titleRu || article.title).toLowerCase()));
  const lead =
    titles.size === 1
      ? "Заголовки совпадают, издания расходятся в деталях описания."
      : "Издания формулируют событие по-разному.";
  return `${lead}\n\n${lines.join("\n\n")}`;
}
