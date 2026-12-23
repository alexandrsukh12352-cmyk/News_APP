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
  "россия",
  "москве",
  "москва",
  "заявил",
  "заявила",
  "сообщил",
  "сообщила",
  "преддверии",
  "нового",
  "новый",
  "года",
  "году",
  "сегодня",
  "вчера",
]);

function stem(token: string) {
  return token.length >= 6 ? token.slice(0, 6) : token;
}

function sameToken(left: string, right: string) {
  return left === right || (left.length >= 6 && right.length >= 6 && stem(left) === stem(right));
}

export function listingBody(body: string) {
  return (body.match(/\b\d{1,2}:\d{2}\b/g) || []).length >= 4;
}

export function bodyFitsTitle(article: ArticleRecord, body: string) {
  if (listingBody(body)) return false;
  const titleTokens = tokens(article.titleRu || article.title).filter((token) => token.length >= 5 && !COMMON.has(token));
  if (!titleTokens.length) return false;
  const bodyTokens = tokens(body.slice(0, 700));
  return titleTokens.some((token) => bodyTokens.some((other) => sameToken(token, other)));
}

function articleText(article: ArticleRecord) {
  const body = article.bodyRu || article.body || "";
  const usable = body && bodyFitsTitle(article, body) ? body.slice(0, 500) : "";
  return `${article.titleRu || article.title} ${article.summaryRu || article.summary} ${usable}`;
}

function awardStory(text: string) {
  const hay = text.toLowerCase();
  return hay.includes("вручил") && (hay.includes("геро") || hay.includes("орден") || hay.includes("наград"));
}

const FIRST_NAMES = new Set([
  "александр",
  "александру",
  "александра",
  "михаил",
  "михаилу",
  "михаила",
  "владимир",
  "владимиру",
  "владимира",
  "андрей",
  "андрею",
  "андрея",
  "николай",
  "николаю",
  "сергей",
  "сергею",
  "дмитрий",
  "дмитрию",
  "никас",
  "никасу",
  "никаса",
]);

function titleNames(title: string) {
  return title
    .split(/\s+/)
    .slice(1)
    .flatMap((word) => {
      const clean = word.replace(/[^A-Za-zА-Яа-яЁё-]/g, "");
      if (clean.length < 5 || clean[0] !== clean[0].toUpperCase() || clean[0] === clean[0].toLowerCase()) return [];
      return tokens(clean).filter((token) => token.length >= 5 && !COMMON.has(token) && !FIRST_NAMES.has(token));
    });
}

function awardLinked(left: ArticleRecord, right: ArticleRecord) {
  const leftText = articleText(left);
  const rightText = articleText(right);
  if (!awardStory(leftText) || !awardStory(rightText)) return false;
  const leftNames = titleNames(left.titleRu || left.title);
  const rightNames = titleNames(right.titleRu || right.title);
  if (!leftNames.length || !rightNames.length) return false;
  const rightHay = tokens(rightText);
  const leftHay = tokens(leftText);
  return (
    leftNames.some((name) => rightHay.some((token) => sameToken(name, token))) ||
    rightNames.some((name) => leftHay.some((token) => sameToken(name, token)))
  );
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

  const prepared = articles
    .map((article) => {
      const itemTokens = tokens(`${article.titleRu || article.title} ${article.title}`);
      return {
        article,
        tokens: itemTokens,
        tokenSet: new Set(itemTokens),
        distinctive: itemTokens.filter((token) => token.length >= 5 && !COMMON.has(token)),
        stems: new Set(
          itemTokens.filter((token) => token.length >= 6 && !COMMON.has(token)).map(stem),
        ),
        time: new Date(article.publishedAt).getTime(),
      };
    })
    .sort((left, right) => left.time - right.time);

  for (let i = 0; i < prepared.length; i += 1) {
    for (let j = i + 1; j < prepared.length; j += 1) {
      const gap = prepared[j].time - prepared[i].time;
      if (gap > WINDOW_MS) break;
      const sameSource = prepared[i].article.sourceId === prepared[j].article.sourceId;
      if (gap > (sameSource ? SAME_SOURCE_WINDOW_MS : WINDOW_MS)) continue;
      const score = jaccard(prepared[i].tokens, prepared[j].tokens);
      let shared = 0;
      for (const token of prepared[i].tokens) if (prepared[j].tokenSet.has(token)) shared += 1;
      const named = prepared[i].distinctive.some(
        (token) =>
          prepared[j].tokenSet.has(token) || (token.length >= 6 && prepared[j].stems.has(stem(token))),
      );
      if (sameSource) {
        if (named && (score >= 0.62 || (shared >= 4 && score >= 0.45))) union(i, j);
        continue;
      }
      if (named && (score >= 0.34 || (shared >= 3 && score >= 0.22))) union(i, j);
      else if (gap <= 8 * 60 * 60 * 1000 && awardLinked(prepared[i].article, prepared[j].article)) union(i, j);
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
