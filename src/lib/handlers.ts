import { fetchArticleBody } from "./article";
import {
  completeChat,
  completeChatResult,
  contextLimitFor,
  MissingKeyError,
  PROJECT_SYSTEM,
  readProviderBalance,
  translateToRussian,
} from "./ai";
import { bodyFitsTitle, collapseBySource, differenceNotes } from "./cluster";
import {
  addMessage,
  createThread,
  deleteSource,
  deleteThread,
  getArticle,
  getSetting,
  listArticles,
  listMessages,
  listSources,
  listThreads,
  listBookmarks,
  listWatches,
  saveBookmark,
  saveWatch,
  deleteBookmark,
  deleteWatch,
  threadUsage,
  touchThread,
  markViewed,
  publicSettings,
  saveSource,
  secretKey,
  setSetting,
  upsertArticle,
} from "./db";
import { limitResponse, takeLimit } from "./limit";
import { assertPublicUrl } from "./net";
import { buildCards, feedIsStale, refreshFeeds, translatePending } from "./pipeline";
import { loadEvents, type EventPeriod } from "./events";
import { flush } from "@/lib/sql";
import { rankCards } from "./rank";
import { countCategories } from "./taxonomy";
import { loadVlDetails } from "./vl-afisha";
import { mapConfigResponse, mapTileResponse } from "./map-tiles";
import { updatesForWatch, watchTokens } from "./saved";
import { searchNews, searchScience } from "./research";
import { clearLearning, hideCard, hideIdea, restoreCard } from "./taste";
import type { HideIdea, HideMode } from "./mute";
import { pickToday, TODAY_SIZE } from "./today";
import { hashId } from "./text";
import type {
  AgentMode,
  Complexity,
  Country,
  FeedFilters,
  FilterSet,
  FeedShelf,
  FeedView,
  WatchKind,
  Recency,
  SourceDef,
} from "./types";

export async function handleApi(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, "") || "/";

  if (path === "/api/feed" && request.method === "GET") return feed(url);
  if (path === "/api/events" && request.method === "GET") return eventsGet(url);
  if (path === "/api/event-details" && request.method === "GET") return eventDetails(url);
  if (path === "/api/map-config" && request.method === "GET") return mapConfigResponse();
  if (path === "/api/map-tile" && request.method === "GET") return mapTileResponse(url);
  if (path === "/api/refresh" && request.method === "POST") return refresh(url);
  if (path === "/api/translate" && request.method === "POST") return translate();
  if (path === "/api/settings" && request.method === "GET") return settingsGet();
  if (path === "/api/settings" && request.method === "POST") return settingsPost(request);
  if (path === "/api/chat" && request.method === "GET") return chatGet(url);
  if (path === "/api/chat" && request.method === "POST") return chatPost(request);
  if (path === "/api/chat" && request.method === "DELETE") return chatDelete(url);
  if (path === "/api/hide" && request.method === "POST") return hidePost(request);
  if (path === "/api/hide-idea" && request.method === "POST") return hideIdeaPost(request);
  if (path === "/api/today" && request.method === "GET") return todayGet();
  if (path === "/api/sets" && request.method === "GET") return Response.json({ sets: await readSets() });
  if (path === "/api/sets" && request.method === "POST") return setsPost(request);
  if (path === "/api/saved" && request.method === "GET") return savedGet();
  if (path === "/api/saved" && request.method === "POST") return savedPost(request);

  const preview = path.match(/^\/api\/story\/([^/]+)\/preview$/);
  if (preview && request.method === "POST") return storyPreview(decodeURIComponent(preview[1]));

  const story = path.match(/^\/api\/story\/([^/]+)$/);
  if (story && (request.method === "GET" || request.method === "POST")) {
    return storyGet(decodeURIComponent(story[1]));
  }

  return Response.json({ error: "Неизвестный запрос" }, { status: 404 });
}

async function eventDetails(url: URL) {
  const id = url.searchParams.get("id") || "";
  if (!/^\d{1,10}$/.test(id)) return Response.json({ error: "Событие не указано" }, { status: 400 });
  if (!(await takeLimit("event-details", 40, 60_000))) return limitResponse("Слишком много карточек подряд.");
  try {
    return Response.json(await loadVlDetails(id));
  } catch {
    return Response.json({ error: "Подробности не загрузились" }, { status: 502 });
  }
}

const EVENT_PERIODS: EventPeriod[] = ["today", "tomorrow", "weekend", "week"];

async function eventsGet(url: URL) {
  const when = EVENT_PERIODS.find((item) => item === url.searchParams.get("when")) || "today";
  const query = {
    when,
    nodes: url.searchParams.get("cats")?.split(",").filter(Boolean),
    freeOnly: url.searchParams.get("free") === "1",
    query: url.searchParams.get("q") || undefined,
  } as const;
  if (url.searchParams.get("stream") !== "1") {
    try {
      return Response.json(await loadEvents(query));
    } catch {
      return Response.json({ error: "Не удалось загрузить события" }, { status: 502 });
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
      try {
        await loadEvents(query, (snapshot) => send({ type: snapshot.done ? "done" : "partial", ...snapshot }));
      } catch {
        send({ type: "error", error: "Не удалось загрузить события" });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function feed(url: URL) {
  try {
    const articles = await listArticles();
    const sources = await listSources();
    const interestIds = new Set(sources.filter((source) => source.shelf === "interest").map((source) => source.id));
    const platformIds = new Set(sources.filter((source) => source.shelf === "platform").map((source) => source.id));
    const lane = url.searchParams.get("lane") === "platforms" ? "platforms" : "main";
    const viewParam = url.searchParams.get("view");
    const view: FeedView =
      viewParam === "bookmarks" || viewParam === "watch" ? viewParam : "feed";
    const bookmarks = view === "bookmarks" ? await listBookmarks() : [];
    const needsRefresh =
      view === "feed" &&
      (articles.length === 0 ||
        (lane === "platforms" && !articles.some((article) => platformIds.has(article.sourceId))) ||
        (lane !== "platforms" &&
          url.searchParams.get("shelf") === "interests" &&
          !articles.some((article) => interestIds.has(article.sourceId))) ||
        (await feedIsStale(
          lane === "platforms" ? "platforms" : url.searchParams.get("shelf") === "interests" ? "interests" : "all",
        )));
    const filters: FeedFilters = {
      recency: (url.searchParams.get("recency") as Recency) || "today",
      customFrom: url.searchParams.get("from") || undefined,
      customTo: url.searchParams.get("to") || undefined,
      cats: split<string>(url.searchParams.get("cats")),
      countries: split<Country>(url.searchParams.get("countries")),
      sources: split<string>(url.searchParams.get("sources")),
      unreadOnly: url.searchParams.get("unread") === "1",
      multiOnly: url.searchParams.get("multi") === "1",
      attentionOnly: url.searchParams.get("attention") === "1",
      shelf: (url.searchParams.get("shelf") as FeedShelf) === "interests" ? "interests" : "news",
      lane,
      view,
      savedIds: bookmarks.map((item) => item.cardId),
      query: url.searchParams.get("q") || undefined,
      sort: (["fresh", "important"] as const).find((item) => item === url.searchParams.get("sort")) || "smart",
    };
    const all = await buildCards(filters);
    const facets = countCategories(all);
    const matched = rankCards(
      filters.cats.length ? all.filter((card) => card.cats.some((id) => filters.cats.includes(id))) : all,
      filters.cats,
      filters.sort,
      Date.now(),
    );
    const offset = Math.max(0, Number(url.searchParams.get("offset") || "0") || 0);
    const limit = Math.min(40, Math.max(1, Number(url.searchParams.get("limit") || "24") || 24));
    const cards = matched.slice(offset, offset + limit).map((card) => ({
      ...card,
      summary: card.summary.slice(0, 420),
    }));
    const settings = await publicSettings();
    const pendingTranslation = articles.filter(
      (article) => article.language !== "ru" && (!article.titleRu || (article.summary && !article.summaryRu)),
    ).length;
    return Response.json({
      cards,
      total: articles.length,
      totalCards: matched.length,
      facets,
      hasMore: offset + cards.length < matched.length,
      hasKey: settings.hasKey,
      pendingTranslation,
      needsRefresh,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Лента не загрузилась";
    return Response.json({ error: message, cards: [] }, { status: 500 });
  }
}

async function refresh(url: URL) {
  if (!(await takeLimit("refresh", 2, 60_000))) {
    return limitResponse("Ленту можно обновить чуть позже.");
  }
  try {
    const scope =
      url.searchParams.get("shelf") === "platforms"
        ? "platforms"
        : url.searchParams.get("shelf") === "interests"
          ? "interests"
          : "all";
    const result = await refreshFeeds(scope);
    const fresh = (await listArticles())
      .filter((article) => article.attention && Date.now() - new Date(article.publishedAt).getTime() <= 3 * 60 * 60 * 1000)
      .slice(0, 3)
      .map((article) => article.titleRu || article.title);
    return Response.json({ ...result, urgent: fresh });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Обновить ленту не удалось";
    return Response.json({ error: message }, { status: 500 });
  }
}

async function translate() {
  if (!(await takeLimit("translate", 8, 60_000))) {
    return limitResponse("Перевод продолжится через несколько секунд.");
  }
  try {
    const result = await translatePending(12);
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Перевод не получился";
    return Response.json({ error: message, translated: 0, pending: 0 }, { status: 500 });
  }
}

async function readSets(): Promise<FilterSet[]> {
  try {
    return JSON.parse((await getSetting("sets")) || "[]") as FilterSet[];
  } catch {
    return [];
  }
}

async function setsPost(request: Request) {
  const body = (await request.json()) as { name?: string; filters?: FeedFilters; remove?: string };
  let sets = await readSets();
  if (body.remove) sets = sets.filter((set) => set.id !== body.remove);
  const name = (body.name || "").trim().slice(0, 30);
  if (name && body.filters) {
    if (sets.length >= 30) return Response.json({ error: "Наборов уже достаточно" }, { status: 400 });
    const list = (value: unknown) =>
      Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, 60) : [];
    const filters = {
      ...body.filters,
      cats: list(body.filters.cats),
      sources: list(body.filters.sources),
    };
    // Saving under an existing name replaces that set.
    sets = [...sets.filter((set) => set.name !== name), { id: hashId(`${name}-${Date.now()}`), name, filters }];
  }
  await setSetting("sets", JSON.stringify(sets));
  await flush();
  return Response.json({ sets });
}

async function hideIdeaPost(request: Request) {
  if (!(await takeLimit("hide-idea", 20, 60_000))) return limitResponse("Подождите немного.");
  const body = (await request.json()) as { title?: string };
  return Response.json(await hideIdea((body.title || "").slice(0, 180)));
}

/** The list for the day stays the same while it is being read, so it is stored by article ids. */
async function todayGet() {
  try {
    const base: FeedFilters = {
      recency: "3days",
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
    const news = await buildCards({ ...base, recency: "today" });
    const interests = await buildCards({ ...base, shelf: "interests" });
    const day = new Date().toLocaleDateString("sv");
    let stored: { day?: string; items?: { article: string; reason: string }[] } = {};
    try {
      stored = JSON.parse((await getSetting("today")) || "{}");
    } catch {
      stored = {};
    }
    const byArticle = new Map([...news, ...interests].flatMap((card) => card.articleIds.map((id) => [id, card])));
    let items = stored.day === day
      ? (stored.items || []).flatMap((item) => {
          const card = byArticle.get(item.article);
          return card ? [{ card, reason: item.reason }] : [];
        })
      : [];
    // A list made before the feeds were loaded is too short to keep.
    if (items.length < TODAY_SIZE - 2) {
      items = pickToday(news, interests, Date.now());
      await setSetting(
        "today",
        JSON.stringify({ day, items: items.map((item) => ({ article: item.card.articleIds[0], reason: item.reason })) }),
      );
    }
    return Response.json({ items });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Подборка не загрузилась";
    return Response.json({ error: message, items: [] }, { status: 500 });
  }
}

async function hidePost(request: Request) {
  if (!(await takeLimit("hide", 30, 60_000))) {
    return limitResponse("Скрывать новости можно чуть позже.");
  }
  try {
    const body = (await request.json()) as { id?: string; title?: string; mode?: string; idea?: HideIdea };
    if (!body.id || body.id.length > 80) return Response.json({ error: "Новость не указана" }, { status: 400 });
    const mode: HideMode = body.mode === "similar" || body.mode === "topic" ? body.mode : "one";
    const words = (value: unknown) =>
      Array.isArray(value) ? value.filter((word): word is string => typeof word === "string").slice(0, 8) : [];
    const idea = body.idea
      ? {
          topic: String(body.idea.topic || "").slice(0, 40),
          similar: words(body.idea.similar),
          topicWords: words(body.idea.topicWords),
        }
      : undefined;
    await hideCard(body.id, body.title || "Скрытая новость", mode, idea);
    await flush();
    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось скрыть новость";
    return Response.json({ error: message }, { status: 500 });
  }
}

async function settingsGet() {
  try {
    return Response.json(await publicSettings());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Настройки не загрузились";
    return Response.json({ error: message }, { status: 500 });
  }
}

async function settingsPost(request: Request) {
  try {
    const body = (await request.json()) as {
      provider?: string;
      baseUrl?: string;
      model?: string;
      apiKey?: string;
      aiButton?: string;
      refreshMinutes?: number;
      attentionEnabled?: boolean;
      learnHidden?: boolean;
      restoreId?: string;
      clearLearning?: boolean;
      sources?: { id: string; enabled: boolean }[];
      addSource?: { name: string; feedUrl: string };
      removeSourceId?: string;
    };

    if (body.provider) {
      const allowed = new Set(["openai", "anthropic", "google", "xai", "openrouter", "deepseek"]);
      if (!allowed.has(body.provider)) throw new Error("Выберите сервис из списка");
      await setSetting("provider", body.provider);
      await setSetting("baseUrl", "");
    }
    if (body.model) await setSetting("model", body.model.slice(0, 80));
    if (body.apiKey) await setSetting("apiKey", body.apiKey.trim());
    if (body.aiButton) await setSetting("aiButton", body.aiButton);
    if (body.refreshMinutes) {
      await setSetting(
        "refreshMinutes",
        String(Math.min(180, Math.max(5, body.refreshMinutes))),
      );
    }
    if (typeof body.attentionEnabled === "boolean") {
      await setSetting("attentionEnabled", body.attentionEnabled ? "1" : "0");
    }
    if (typeof body.learnHidden === "boolean") {
      await setSetting("learnHidden", body.learnHidden ? "1" : "0");
    }
    if (body.restoreId) await restoreCard(body.restoreId);
    if (body.clearLearning) await clearLearning();
    if (body.sources) {
      const current = await listSources();
      for (const patch of body.sources) {
        const source = current.find((item) => item.id === patch.id);
        if (source) await saveSource({ ...source, enabled: patch.enabled });
      }
    }
    if (body.addSource?.name && body.addSource.feedUrl) {
      const customCount = (await listSources()).filter((source) => !source.builtin).length;
      if (customCount >= 24) throw new Error("Своих источников уже достаточно");
      await assertPublicUrl(body.addSource.feedUrl);
      const source: SourceDef = {
        id: `custom-${hashId(body.addSource.feedUrl)}`,
        name: body.addSource.name.slice(0, 60),
        feedUrl: body.addSource.feedUrl,
        homepage: body.addSource.feedUrl,
        language: "mixed",
        kind: "news",
        enabled: true,
        builtin: false,
      };
      await saveSource(source);
    }
    if (body.removeSourceId) {
      const source = (await listSources()).find((item) => item.id === body.removeSourceId);
      if (source && !source.builtin) await deleteSource(source.id);
    }

    await flush();
    return Response.json(await publicSettings());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось сохранить настройки";
    const invalid =
      message.includes("https") ||
      message.includes("недоступен") ||
      message.includes("Некорректный") ||
      message.includes("Разрешены") ||
      message.includes("достаточно") ||
      message.includes("списка");
    return Response.json({ error: message }, { status: invalid ? 400 : 500 });
  }
}

async function chatPayload(threadId: string) {
  const settings = await publicSettings();
  const messages = await listMessages(threadId);
  const lastAssistant = [...messages].reverse().find((item) => item.role === "assistant");
  const last = {
    prompt: lastAssistant?.promptTokens || 0,
    completion: lastAssistant?.completionTokens || 0,
    total: (lastAssistant?.promptTokens || 0) + (lastAssistant?.completionTokens || 0),
  };
  const chat = await threadUsage(threadId);
  const contextLimit = contextLimitFor(settings.model);
  return {
    threads: await listThreads(),
    messages,
    usage: {
      last,
      chat,
      contextLimit,
      remainingContext: Math.max(0, contextLimit - last.prompt),
      balance: await readProviderBalance(),
    },
  };
}

async function chatGet(url: URL) {
  try {
    const threadId = url.searchParams.get("thread") || "main";
    return Response.json(await chatPayload(threadId));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Чат не загрузился";
    return Response.json({ error: message, threads: [], messages: [] }, { status: 500 });
  }
}

async function chatDelete(url: URL) {
  try {
    const threadId = url.searchParams.get("thread") || "";
    if (!threadId) return Response.json({ error: "Чат не выбран" }, { status: 400 });
    await deleteThread(threadId);
    let threads = await listThreads();
    if (!threads.length) {
      const now = new Date().toISOString();
      await createThread({
        id: "main",
        parentId: null,
        title: "Новый чат",
        mode: "chat",
        createdAt: now,
        updatedAt: now,
      });
      threads = await listThreads();
    }
    const nextId = threads[0]?.id || "main";
    return Response.json(await chatPayload(nextId));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Чат не удалился";
    return Response.json({ error: message }, { status: 500 });
  }
}

async function chatPost(request: Request) {
  if (!(await takeLimit("chat", 12, 10 * 60_000))) {
    return limitResponse("Слишком много запросов к чату. Подождите немного.");
  }
  const body = (await request.json()) as {
    action?: string;
    threadId?: string;
    message?: string;
    mode?: AgentMode;
    complexity?: Complexity;
    model?: string;
  };
  if (body.action === "create") {
    const now = new Date().toISOString();
    const thread = {
      id: `chat-${hashId(`${now}-${Math.random()}`)}`,
      parentId: null,
      title: "Новый чат",
      mode: body.mode || "chat",
      createdAt: now,
      updatedAt: now,
    };
    await createThread(thread);
    return Response.json(await chatPayload(thread.id));
  }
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
  const existing = await listMessages(threadId);
  if (existing.filter((item) => item.role === "user").length === 1) {
    await touchThread(threadId, message);
  }

  try {
    const mode = body.mode || "chat";
    const context = await buildContext(mode, message);
    const history = existing
      .slice(-8)
      .map((item) => ({ role: item.role, content: item.content }));
    const earlier = history.slice(0, -1);
    const result = await completeChatResult({
      system: `${PROJECT_SYSTEM}\nРежим: ${modeLabel(mode)}. Сложность: ${body.complexity || "normal"}.`,
      messages: [
        ...earlier.slice(Math.max(0, earlier.findIndex((item) => item.role === "user"))),
        {
          role: "user",
          content: `${context}\n\nЗапрос пользователя:\n${message}`,
        },
      ],
      complexity: body.complexity,
      model: body.model,
    });

    let finalAnswer = result.text;
    if (mode === "plan") {
      const child = await createPlanThread(message, result.text);
      finalAnswer = `${result.text}\n\nСоздан подчат: ${child.title}`;
    }

    await addMessage(threadId, {
      id: hashId(`${threadId}-${Date.now()}-assistant`),
      role: "assistant",
      content: finalAnswer,
      createdAt: new Date().toISOString(),
      promptTokens: result.usage.prompt,
      completionTokens: result.usage.completion,
    });
    return Response.json(await chatPayload(threadId));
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
      ...(await chatPayload(threadId)),
      error: text,
    });
  }
}

async function savedGet() {
  try {
    const articles = await listArticles();
    const watches = await listWatches();
    return Response.json({
      bookmarks: await listBookmarks(),
      watches: watches.map((watch) => ({ ...watch, updates: updatesForWatch(articles, watch) })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Сохранённое не загрузилось";
    return Response.json({ error: message, bookmarks: [], watches: [] }, { status: 500 });
  }
}

async function savedPost(request: Request) {
  try {
    const body = (await request.json()) as {
      bookmark?: { cardId?: string; title?: string };
      unbookmark?: string;
      watch?: { kind?: WatchKind; cardId?: string; title?: string };
      unwatch?: string;
    };
    if (body.bookmark?.cardId && body.bookmark.title) {
      await saveBookmark({
        id: body.bookmark.cardId,
        cardId: body.bookmark.cardId,
        title: body.bookmark.title.slice(0, 180),
        createdAt: new Date().toISOString(),
      });
    }
    if (body.unbookmark) await deleteBookmark(body.unbookmark);
    if (body.watch?.title && (body.watch.kind === "story" || body.watch.kind === "topic")) {
      const title = body.watch.title.slice(0, 180);
      await saveWatch({
        id: hashId(`${body.watch.kind}|${body.watch.cardId || ""}|${title}`),
        kind: body.watch.kind,
        title,
        cardId: body.watch.cardId || null,
        tokens: watchTokens(title, body.watch.kind),
        createdAt: new Date().toISOString(),
      });
    }
    if (body.unwatch) await deleteWatch(body.unwatch);
    await flush();
    return savedGet();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Сохранить не удалось";
    return Response.json({ error: message }, { status: 500 });
  }
}

async function storyPreview(id: string) {
  if (!(await takeLimit("story", 40, 10 * 60_000))) {
    return limitResponse("Слишком много открытых новостей. Подождите немного.");
  }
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

const TEXT_VERSION = 2;
const PAGE_CHROME =
  /article__|Лента новостей|&#x27;|Image caption|yaContextCb|adfox|schema\.org|Купить подписку|Оформите подписку|Читайте нас в MAX|защите персональных данных|window\./i;

async function storyGet(id: string) {
  if (!(await takeLimit("story", 40, 10 * 60_000))) {
    return limitResponse("Слишком много открытых новостей. Подождите немного.");
  }
  const articles = (await listArticles()).filter(
    (article) => article.clusterId === id || article.id === id,
  );
  if (!articles.length) {
    return Response.json({ error: "Новость не найдена" }, { status: 404 });
  }
  await markViewed(articles.map((article) => article.id));

  const hasKey = Boolean(await secretKey());
  let translationError = "";
  await Promise.all(
    articles.map(async (article) => {
      if (article.textVersion !== TEXT_VERSION || !article.body) {
        const fetched = await fetchArticleBody(article.url);
        article.fetchedBody = true;
        const usable = fetched.body && bodyFitsTitle(article, fetched.body) && !PAGE_CHROME.test(fetched.body);
        const stale = article.body && (PAGE_CHROME.test(article.body) || !bodyFitsTitle(article, article.body));
        if (usable || stale) {
          article.body = usable ? fetched.body : null;
          article.bodyRu = null;
        }
        if (usable) article.textVersion = TEXT_VERSION;
        if (fetched.finalUrl.startsWith("http")) article.url = fetched.finalUrl;
        await upsertArticle(article);
      }
      if (!hasKey || article.language === "ru") return;
      try {
        article.titleRu ||= await translateToRussian(article.title);
        if (article.summary) article.summaryRu ||= await translateToRussian(article.summary);
        if (article.body) article.bodyRu ||= await translateToRussian(article.body);
      } catch (error) {
        if (!(error instanceof MissingKeyError)) {
          translationError ||= error instanceof Error ? error.message : "Перевод не получился";
        }
      }
      await upsertArticle(article);
    }),
  );

  const stored = (
    await Promise.all(articles.map((article) => getArticle(article.id)))
  ).filter((article) => article !== null);
  const fresh = collapseBySource(stored);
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

  const earliest = [...stored].sort(
    (a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime(),
  )[0];

  return Response.json({
    articles: fresh.map((article) => ({
      ...article,
      also: stored
        .filter((item) => item.sourceId === article.sourceId && item.id !== article.id)
        .map((item) => ({ title: item.titleRu || item.title, url: item.url })),
    })),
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
    translationError,
  });
}

function split<T extends string>(value: string | null): T[] {
  if (!value) return [];
  return value.split(",").filter(Boolean) as T[];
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
