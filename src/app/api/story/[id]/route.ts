import { fetchArticleBody } from "@/lib/article";
import { translateToRussian, completeChat, MissingKeyError, PROJECT_SYSTEM } from "@/lib/ai";
import { differenceNotes } from "@/lib/cluster";
import { getArticle, listArticles, markViewed, secretKey, upsertArticle } from "@/lib/db";
import { refuseCrossSite } from "@/lib/guard";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const articles = (await listArticles()).filter(
    (article) => article.clusterId === id || article.id === id,
  );
  if (!articles.length) {
    return Response.json({ error: "Новость не найдена" }, { status: 404 });
  }
  await markViewed(articles.map((article) => article.id));

  for (const article of articles) {
    const dirty =
      !article.body ||
      /article__|Лента новостей|&#x27;|Image caption|</i.test(article.body);
    if (dirty) {
      article.bodyRu = null;
    }
    if (dirty) {
      const fetched = await fetchArticleBody(article.url);
      article.fetchedBody = true;
      if (fetched.body) article.body = fetched.body;
      if (fetched.finalUrl.startsWith("http")) article.url = fetched.finalUrl;
      await upsertArticle(article);
    }
    if ((await secretKey()) && article.language !== "ru") {
      try {
        if (!article.titleRu) article.titleRu = await translateToRussian(article.title);
        if (article.summary && !article.summaryRu) {
          article.summaryRu = await translateToRussian(article.summary);
        }
        if (article.body && !article.bodyRu) {
          article.bodyRu = await translateToRussian(article.body);
        }
        await upsertArticle(article);
      } catch (error) {
        if (!(error instanceof MissingKeyError)) {
          // Keep the original text if translation fails.
        }
      }
    }
  }

  const fresh = (
    await Promise.all(articles.map((article) => getArticle(article.id)))
  ).filter((article) => article !== null);
  let differences = differenceNotes(fresh);
  if ((await secretKey()) && fresh.length > 1) {
    try {
      differences = await completeChat({
        complexity: "normal",
        system: PROJECT_SYSTEM,
        messages: [
          {
            role: "user",
            content: `Сравни, в чём разница подачи одной новости в разных изданиях. Пиши коротко, по пунктам, без выдуманных фактов.\n\n${fresh
              .map(
                (article) =>
                  `${article.sourceName}\nЗаголовок: ${article.titleRu || article.title}\nТекст: ${(article.bodyRu || article.body || article.summaryRu || article.summary).slice(0, 1200)}`,
              )
              .join("\n\n")}`,
          },
        ],
      });
    } catch {
      differences = differenceNotes(fresh);
    }
  }

  const earliest = [...fresh].sort(
    (a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime(),
  )[0];

  return Response.json({
    articles: fresh,
    differences,
    origin: {
      sourceName: earliest.sourceName,
      url: earliest.url,
      publishedAt: earliest.publishedAt,
      note:
        earliest.originHint ||
        "Это самая ранняя из собранных публикаций. Цепочка до первоисточника может быть неполной.",
    },
    needsKey: !(await secretKey()) && fresh.some((article) => article.language !== "ru"),
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const blocked = refuseCrossSite(request);
  if (blocked) return blocked;
  return GET(request, context);
}
