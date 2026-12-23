import { completeChat, MissingKeyError, PROJECT_SYSTEM } from "@/lib/ai";
import {
  addMessage,
  createThread,
  listArticles,
  listMessages,
  listThreads,
} from "@/lib/db";
import { refuseCrossSite } from "@/lib/guard";
import { searchNews, searchScience } from "@/lib/research";
import { hashId } from "@/lib/text";
import type { AgentMode, Complexity } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const threadId = url.searchParams.get("thread") || "main";
    return Response.json({
      threads: await listThreads(),
      messages: await listMessages(threadId),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Чат не загрузился";
    return Response.json({ error: message, threads: [], messages: [] }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const blocked = refuseCrossSite(request);
  if (blocked) return blocked;
  const body = (await request.json()) as {
    threadId?: string;
    message?: string;
    mode?: AgentMode;
    complexity?: Complexity;
    model?: string;
  };
  const threadId = body.threadId || "main";
  const message = (body.message || "").trim();
  if (!message) {
    return Response.json({ error: "Пустое сообщение" }, { status: 400 });
  }

  const now = new Date().toISOString();
  await addMessage(threadId, {
    id: hashId(`${threadId}-${now}-user-${message}`),
    role: "user",
    content: message,
    createdAt: now,
  });

  try {
    const mode = body.mode || "chat";
    const context = await buildContext(mode, message);
    const history = (await listMessages(threadId))
      .slice(-8)
      .map((item) => ({ role: item.role, content: item.content }));
    const answer = await completeChat({
      system: `${PROJECT_SYSTEM}\nРежим: ${modeLabel(mode)}. Сложность: ${body.complexity || "normal"}.`,
      messages: [
        {
          role: "user",
          content: `${context}\n\nЗапрос пользователя:\n${message}`,
        },
        ...history.slice(0, -1),
      ],
      complexity: body.complexity,
      model: body.model,
    });

    let finalAnswer = answer;
    if (mode === "plan") {
      const child = await createPlanThread(message, answer);
      finalAnswer = `${answer}\n\nСоздан подчат: ${child.title}`;
    }

    await addMessage(threadId, {
      id: hashId(`${threadId}-${Date.now()}-assistant`),
      role: "assistant",
      content: finalAnswer,
      createdAt: new Date().toISOString(),
    });
    return Response.json({
      threads: await listThreads(),
      messages: await listMessages(threadId),
    });
  } catch (error) {
    const text =
      error instanceof MissingKeyError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Не удалось получить ответ";
    await addMessage(threadId, {
      id: hashId(`${threadId}-${Date.now()}-error`),
      role: "assistant",
      content: text,
      createdAt: new Date().toISOString(),
    });
    return Response.json({
      threads: await listThreads(),
      messages: await listMessages(threadId),
      error: text,
    });
  }
}

function modeLabel(mode: AgentMode) {
  if (mode === "deep") return "глубокий поиск";
  if (mode === "science") return "научный подбор материалов";
  if (mode === "plan") return "план и постановка задачи подчату";
  return "обычный ответ по ленте";
}

async function buildContext(mode: AgentMode, message: string) {
  const news = (await listArticles())
    .slice(0, 18)
    .map(
      (article) =>
        `- ${article.sourceName}: ${article.titleRu || article.title} (${article.url})`,
    )
    .join("\n");

  if (mode === "deep") {
    const found = await searchNews(message);
    return `Свежие материалы ленты:\n${news}\n\nНайденные материалы:\n${found
      .map((item) => `- ${item.title}\n  ${item.url}\n  ${item.note}`)
      .join("\n")}`;
  }
  if (mode === "science") {
    const found = await searchScience(message);
    return `Найденные материалы. Используй только их и укажи уровень:\n${
      found
        .map((item) => `- [${item.level}] ${item.title}\n  ${item.url}\n  ${item.note}`)
        .join("\n") || "Подходящих открытых материалов не найдено."
    }`;
  }
  return `Свежие материалы ленты:\n${news || "Лента пока пуста."}`;
}

async function createPlanThread(message: string, plan: string) {
  const thread = {
    id: `sub-${hashId(`${Date.now()}-${message}`)}`,
    parentId: "main",
    title: message.slice(0, 48),
    mode: "chat" as const,
    createdAt: new Date().toISOString(),
  };
  await createThread(thread);
  await addMessage(thread.id, {
    id: hashId(`${thread.id}-plan`),
    role: "assistant",
    content: `Задача из основного чата.\n\n${plan}`,
    createdAt: thread.createdAt,
  });
  return thread;
}
