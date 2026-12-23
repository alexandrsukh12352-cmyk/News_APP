import { completeChat, MissingKeyError, PROJECT_SYSTEM } from "@/lib/ai";
import { listArticles, secretKey } from "@/lib/db";
import { refuseCrossSite } from "@/lib/guard";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const blocked = refuseCrossSite(request);
  if (blocked) return blocked;
  const { id } = await context.params;
  const articles = (await listArticles()).filter(
    (article) => article.clusterId === id || article.id === id,
  );
  if (!articles.length) {
    return Response.json({ error: "Новость не найдена" }, { status: 404 });
  }
  const lead = articles[0];
  const description = lead.summaryRu || lead.summary || "Краткого описания в ленте нет.";
  let retelling = "";
  let needsKey = false;
  if (!(await secretKey())) {
    needsKey = true;
    retelling =
      "Пересказ появится после того, как в настройках будет указан ключ API. Пока показано описание из ленты.";
  } else {
    try {
      retelling = await completeChat({
        complexity: "brief",
        system: PROJECT_SYSTEM,
        messages: [
          {
            role: "user",
            content: `Сделай короткий пересказ новости в 3–4 предложениях. Не добавляй фактов, которых нет в тексте.\n\n${articles
              .map(
                (article) =>
                  `${article.sourceName}: ${article.titleRu || article.title}. ${article.summaryRu || article.summary}`,
              )
              .join("\n")}`,
          },
        ],
      });
    } catch (error) {
      retelling =
        error instanceof MissingKeyError
          ? error.message
          : "Пересказ сейчас не получился. Ниже описание из ленты.";
    }
  }
  return Response.json({
    title: lead.titleRu || lead.title,
    description,
    retelling,
    needsKey,
  });
}
