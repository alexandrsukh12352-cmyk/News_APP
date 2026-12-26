"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  Bell,
  BookOpen,
  Bookmark,
  CalendarDays,
  Eye,
  EyeOff,
  Flame,
  MessageSquare,
  Newspaper,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { TAG_FILTER_LABELS, TAG_LABELS } from "@/lib/classify";
import { INTEREST_LABELS, INTERESTS } from "@/lib/interests";
import { HideSheet } from "@/components/hide-sheet";
import { TodayStrip } from "@/components/today-strip";
import type { HideIdea, HideMode } from "@/lib/mute";
import { AndroidUpdate } from "@/components/android-update";
import { DesktopChrome } from "@/components/desktop-chrome";
import { EventsPane } from "@/components/events-pane";
import { safeImageUrl } from "@/lib/image-url";
import { toParagraphs } from "@/lib/text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type {
  AgentMode,
  AiButtonAction,
  ChatMessage,
  ChatThread,
  BookmarkRecord,
  ChatUsageView,
  ClusterCard,
  Complexity,
  Country,
  FeedFilters,
  FeedView,
  PublicSettings,
  WatchKind,
  WatchView,
  Recency,
  ScienceTag,
  SourceDef,
  Topic,
} from "@/lib/types";

const TOPICS: { id: Topic; label: string }[] = [
  { id: "politics", label: "Политика" },
  { id: "economy", label: "Экономика" },
  { id: "science", label: "Наука" },
  { id: "society", label: "Общество" },
  { id: "incidents", label: "Происшествия" },
];

const COUNTRIES: { id: Country; label: string }[] = [
  { id: "world", label: "Мир" },
  { id: "russia", label: "Россия" },
  { id: "china", label: "Китай" },
  { id: "usa", label: "США" },
  { id: "ukraine", label: "Украина" },
  { id: "europe", label: "Европа" },
];

const RECENCY: { id: Recency; label: string }[] = [
  { id: "hour", label: "Час" },
  { id: "today", label: "Сегодня" },
  { id: "3days", label: "3 дня" },
  { id: "week", label: "Неделя" },
  { id: "custom", label: "Свой период" },
];

const SCIENCE_TAGS = Object.entries(TAG_FILTER_LABELS) as [ScienceTag, string][];

const VIEWS: { id: FeedView; label: string; icon: typeof Bell }[] = [
  { id: "bookmarks", label: "Закладки", icon: Bookmark },
  { id: "watch", label: "Слежение", icon: Bell },
];

const MARK_COLORS = ["#2348c9", "#0f766e", "#8a3ffc", "#a2425f", "#475569", "#8a5a00"];

function SourceMarks({ sources }: { sources: ClusterCard["sources"] }) {
  return (
    <span className="marks" aria-hidden="true">
      {sources.slice(0, 4).map((source) => {
        const code = [...source.id].reduce((sum, char) => sum + char.charCodeAt(0), 0);
        return (
          <i key={source.id} style={{ "--mark": MARK_COLORS[code % MARK_COLORS.length] } as CSSProperties}>
            {source.name.slice(0, 1)}
          </i>
        );
      })}
    </span>
  );
}

function sourceLine(sources: ClusterCard["sources"]): string {
  const names = sources.slice(0, 2).map((source) => source.name).join(", ");
  return sources.length > 2 ? `${names} и ещё ${sources.length - 2}` : names;
}

const EMPTY_FILTERS: FeedFilters = {
  recency: "today",
  topics: [],
  tags: [],
  countries: [],
  sources: [],
  unreadOnly: false,
  multiOnly: false,
  attentionOnly: false,
  mode: null,
  shelf: "news",
  lane: "main",
  view: "feed",
  watchKind: null,
  interests: [],
  interestSubs: [],
  sort: "fresh",
};

interface StoryPayload {
  articles: {
    id: string;
    sourceName: string;
    url: string;
    title: string;
    titleRu: string | null;
    summary: string;
    summaryRu: string | null;
    body: string | null;
    bodyRu: string | null;
    publishedAt: string;
    language: string;
    also?: { title: string; url: string }[];
  }[];
  differences: string;
  origin: { sourceName: string; url: string; publishedAt: string; note: string };
  needsKey: boolean;
  translationError?: string;
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text.trim()) {
    throw new Error("Сервер вернул пустой ответ. Лента сейчас недоступна.");
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      text.trim().startsWith("<")
        ? "Сервер не успел ответить. Нажмите обновление ещё раз."
        : "Сервер вернул ответ, который нельзя прочитать.",
    );
  }
}

function formatTime(iso: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function FeedScrollbar({
  feedRef,
  revision,
  active,
}: {
  feedRef: { current: HTMLDivElement | null };
  revision: number;
  active: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragOffset = useRef(0);
  const [thumb, setThumb] = useState({ top: 0, height: 48, visible: false, value: 0 });

  const sync = useCallback(() => {
    const feed = feedRef.current;
    const track = trackRef.current;
    if (!feed || !track) return;
    const overflow = feed.scrollHeight - feed.clientHeight;
    const trackHeight = track.clientHeight;
    if (overflow <= 1 || trackHeight <= 0) {
      setThumb({ top: 0, height: trackHeight, visible: false, value: 0 });
      return;
    }
    const height = Math.max(36, Math.round((feed.clientHeight / feed.scrollHeight) * trackHeight));
    const travel = Math.max(1, trackHeight - height);
    const top = Math.round((feed.scrollTop / overflow) * travel);
    setThumb({ top, height, visible: true, value: Math.round((top / travel) * 100) });
  }, [feedRef]);

  useEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;
    sync();
    feed.addEventListener("scroll", sync, { passive: true });
    const observer = new ResizeObserver(sync);
    observer.observe(feed);
    if (trackRef.current) observer.observe(trackRef.current);
    return () => {
      feed.removeEventListener("scroll", sync);
      observer.disconnect();
    };
  }, [active, feedRef, revision, sync]);

  function scrollFromPointer(clientY: number, offset: number) {
    const feed = feedRef.current;
    const track = trackRef.current;
    if (!feed || !track) return;
    const rect = track.getBoundingClientRect();
    const overflow = feed.scrollHeight - feed.clientHeight;
    const height = Math.max(36, Math.round((feed.clientHeight / feed.scrollHeight) * rect.height));
    const travel = Math.max(1, rect.height - height);
    const top = Math.min(travel, Math.max(0, clientY - rect.top - offset));
    feed.scrollTop = (top / travel) * overflow;
  }

  return (
    <div
      ref={trackRef}
      className={thumb.visible ? "feed-scroll" : "feed-scroll is-idle"}
      role="scrollbar"
      aria-label="Прокрутка ленты"
      aria-controls="news-feed"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={thumb.visible ? thumb.value : 0}
      onPointerDown={(event) => {
        const track = trackRef.current;
        if (!track || !thumb.visible) return;
        const rect = track.getBoundingClientRect();
        const onThumb = event.clientY >= rect.top + thumb.top && event.clientY <= rect.top + thumb.top + thumb.height;
        dragOffset.current = onThumb ? event.clientY - rect.top - thumb.top : thumb.height / 2;
        track.setPointerCapture(event.pointerId);
        scrollFromPointer(event.clientY, dragOffset.current);
      }}
      onPointerMove={(event) => {
        if (!trackRef.current?.hasPointerCapture(event.pointerId)) return;
        scrollFromPointer(event.clientY, dragOffset.current);
      }}
      onWheel={(event) => {
        const feed = feedRef.current;
        if (!feed) return;
        event.preventDefault();
        feed.scrollTop += event.deltaY;
      }}
    >
      <div className="feed-scroll-thumb" style={{ height: thumb.height, transform: `translateY(${thumb.top}px)` }} />
    </div>
  );
}

export function NewsApp() {
  const [filters, setFilters] = useState<FeedFilters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState<FeedFilters>(EMPTY_FILTERS);
  const [cards, setCards] = useState<ClusterCard[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tab, setTab] = useState<"feed" | "events" | "chat">("feed");
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [watches, setWatches] = useState<WatchView[]>([]);
  const [watchCard, setWatchCard] = useState<ClusterCard | null>(null);
  const [preview, setPreview] = useState<{
    title: string;
    description: string;
    retelling: string;
  } | null>(null);
  const [story, setStory] = useState<StoryPayload | null>(null);
  const [storyLoading, setStoryLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [hideTarget, setHideTarget] = useState<ClusterCard | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const holdTimer = useRef<number | null>(null);
  const held = useRef(false);
  const collecting = useRef(false);
  const translateReload = useRef(0);
  const queryRef = useRef("");
  const cardsRef = useRef<ClusterCard[]>([]);
  const hasMoreRef = useRef(false);
  const loadingMore = useRef(false);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  cardsRef.current = cards;
  hasMoreRef.current = hasMore;

  const query = useMemo(() => {
    const params = new URLSearchParams();
    params.set("recency", filters.recency);
    if (filters.customFrom) params.set("from", filters.customFrom);
    if (filters.customTo) params.set("to", filters.customTo);
    if (filters.topics.length) params.set("topics", filters.topics.join(","));
    if (filters.tags.length) params.set("tags", filters.tags.join(","));
    if (filters.countries.length) params.set("countries", filters.countries.join(","));
    if (filters.sources.length) params.set("sources", filters.sources.join(","));
    if (filters.unreadOnly) params.set("unread", "1");
    if (filters.multiOnly) params.set("multi", "1");
    if (filters.attentionOnly) params.set("attention", "1");
    if (filters.mode) params.set("mode", filters.mode);
    if (filters.shelf === "interests") params.set("shelf", "interests");
    if (filters.lane === "platforms") params.set("lane", "platforms");
    if (filters.view && filters.view !== "feed") params.set("view", filters.view);
    if (filters.interests?.length) params.set("interests", filters.interests.join(","));
    if (filters.interestSubs?.length) params.set("subs", filters.interestSubs.join(","));
    if (filters.sort) params.set("sort", filters.sort);
    return params.toString();
  }, [filters]);
  queryRef.current = query;

  async function loadFeed() {
    try {
      const limit = Math.max(24, cardsRef.current.length);
      const response = await fetch(`/api/feed?${queryRef.current}&limit=${limit}`);
      const data = await readJson<{
        cards: ClusterCard[];
        error?: string;
        hasKey?: boolean;
        pendingTranslation?: number;
        needsRefresh?: boolean;
        hasMore?: boolean;
      }>(response);
      if (!response.ok) throw new Error(data.error || "Лента не загрузилась");
      setCards(data.cards);
      setHasMore(Boolean(data.hasMore));
      setLoadedQuery(queryRef.current);
      setError("");
      writeFeedCache(queryRef.current, data.cards, Boolean(data.hasMore));
      if (data.needsRefresh && !collecting.current) {
        collecting.current = true;
        setLoading(true);
        setStatus("Собираю материалы…");
        void refresh(refreshScopeOf(queryRef.current)).finally(() => {
          collecting.current = false;
          setLoading(false);
        });
      } else if (!data.hasKey && (data.pendingTranslation || 0) > 0) {
        setStatus("Иностранные материалы пока без перевода: укажите ключ API в настройках.");
      }
    } catch (err) {
      setCards([]);
      setLoadedQuery(queryRef.current);
      setError(err instanceof Error ? err.message : "Лента не загрузилась");
    } finally {
      if (!collecting.current) setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/settings")
      .then((response) => readJson<PublicSettings>(response))
      .then((data) => {
        if (!cancelled) setSettings(data);
      })
      .catch(() => undefined);
    void fetch("/api/saved")
      .then((response) => readJson<{ bookmarks?: BookmarkRecord[]; watches?: WatchView[] }>(response))
      .then((data) => {
        if (!cancelled) {
          setBookmarks(data.bookmarks || []);
          setWatches(data.watches || []);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const cached = readFeedCache(query);
      if (!cached) return;
      setCards(cached.cards);
      setHasMore(cached.hasMore);
      setLoadedQuery(query);
      setLoading(false);
    });
    fetch(`/api/feed?${query}&limit=24`)
      .then(async (response) => {
        const data = await readJson<{
          cards: ClusterCard[];
          error?: string;
          hasKey?: boolean;
          pendingTranslation?: number;
          needsRefresh?: boolean;
          hasMore?: boolean;
        }>(response);
        if (!response.ok) throw new Error(data.error || "Лента не загрузилась");
        if (!cancelled) {
          setCards(data.cards);
          setHasMore(Boolean(data.hasMore));
          setLoadedQuery(query);
          setError("");
          writeFeedCache(query, data.cards, Boolean(data.hasMore));
          if (data.needsRefresh && !collecting.current) {
            collecting.current = true;
            setLoading(true);
            setStatus("Собираю материалы…");
            void refresh(refreshScopeOf(query)).finally(() => {
              collecting.current = false;
              if (!cancelled) setLoading(false);
            });
          } else if (!data.hasKey && (data.pendingTranslation || 0) > 0) {
            setStatus("Иностранные материалы пока без перевода: укажите ключ API в настройках.");
          }
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setCards([]);
          setLoadedQuery(query);
          setError(err instanceof Error ? err.message : "Лента не загрузилась");
        }
      })
      .finally(() => {
        if (!cancelled && !collecting.current) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Feed reload follows the query. Refresh is started from this effect when the shelf is empty.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    const day = new Date().toISOString().slice(0, 10);
    const cacheKey = `svodka-events:today:${day}`;
    if (sessionStorage.getItem(cacheKey)) return;
    const timer = window.setTimeout(() => {
      void fetch("/api/events?when=today&stream=1")
        .then(async (response) => {
          if (!response.ok || !response.body) return;
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let last: { events?: unknown; note?: string; type?: string } | null = null;
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            buffer += decoder.decode(chunk.value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";
            for (const line of lines) {
              if (!line.trim()) continue;
              last = JSON.parse(line) as { events?: unknown; note?: string; type?: string };
            }
          }
          if (last?.type === "done" && Array.isArray(last.events)) {
            sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), events: last.events, note: last.note || "" }));
          }
        })
        .catch(() => undefined);
    }, 900);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const node = feedRef.current;
    if (!node || loading || !hasMore) return;
    if (node.scrollHeight <= node.clientHeight + 40) {
      node.dispatchEvent(new Event("scroll"));
    }
  }, [cards.length, hasMore, loading, query]);

  useEffect(() => {
    if (!settings?.hasKey) return;
    let stop = false;
    async function translateFeed() {
      setStatus("Перевожу иностранные новости на русский…");
      while (!stop) {
        const response = await fetch("/api/translate", { method: "POST" });
        const data = await readJson<{
          translated?: number;
          pending?: number;
          error?: string;
        }>(response);
        if (response.status === 429) {
          await new Promise((resolve) => window.setTimeout(resolve, 2500));
          continue;
        }
        if (!response.ok || data.error) {
          if (!stop) setStatus(data.error || "Перевод новостей не получился.");
          break;
        }
        if ((data.translated || 0) > 0) {
          window.clearTimeout(translateReload.current);
          translateReload.current = window.setTimeout(() => {
            void loadFeed();
          }, 1600);
        }
        if (!data.pending || (data.translated || 0) === 0) {
          if (!stop && !data.pending) setStatus("Иностранные новости переведены на русский.");
          break;
        }
      }
    }
    void translateFeed().catch(() => {
      if (!stop) setStatus("Перевод новостей не получился.");
    });
    return () => {
      stop = true;
      window.clearTimeout(translateReload.current);
    };
    // Translation should restart when a key appears, not on every filter change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.hasKey]);

  useEffect(() => {
    if (!settings?.refreshMinutes) return;
    const timer = window.setInterval(() => {
      void refresh();
    }, settings.refreshMinutes * 60 * 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.refreshMinutes]);

  async function refresh(scope: "all" | "interests" | "platforms" = "all") {
    setStatus("Обновляю ленты…");
    // Sources are stored one by one, so the list can fill while the slow ones are still answering.
    const poll = window.setInterval(() => {
      if (cardsRef.current.length < 24) void loadFeed();
    }, 2500);
    try {
      const response = await fetch(
        scope === "all" ? "/api/refresh" : `/api/refresh?shelf=${scope}`,
        { method: "POST" },
      );
      const data = await readJson<{
        added?: number;
        sources?: { ok: boolean }[];
        urgent?: string[];
        error?: string;
      }>(response);
      if (response.status === 429) throw new Error(data.error || "Ленту можно обновить чуть позже.");
      if (!response.ok) throw new Error(data.error || "Обновить ленту не удалось.");
      const failed = (data.sources || []).filter((item) => !item.ok).length;
      const urgent = data.urgent?.[0];
      setStatus(
        urgent
          ? `Срочная новость: ${urgent}`
          : failed
            ? `Добавлено ${data.added}. Не ответили источников: ${failed}.`
            : `Лента обновлена, новых материалов: ${data.added}.`,
      );
      const savedResponse = await fetch("/api/saved");
      if (savedResponse.ok) {
        const saved = await readJson<{ bookmarks?: BookmarkRecord[]; watches?: WatchView[] }>(savedResponse);
        setBookmarks(saved.bookmarks || []);
        setWatches(saved.watches || []);
      }
      await loadFeed();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Обновить ленту не удалось.");
      setLoading(false);
    } finally {
      window.clearInterval(poll);
    }
  }

  async function hideCard(card: ClusterCard, mode: HideMode, idea: HideIdea) {
    const response = await fetch("/api/hide", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: card.id, title: card.title, mode, idea }),
    });
    if (!response.ok) {
      setStatus("Скрыть новость не удалось.");
      return;
    }
    setCards((current) => current.filter((item) => item.id !== card.id));
    setStatus("Скрыто. Вернуть можно в настройках, на вкладке «Лента».");
    if (mode !== "one") await loadFeed();
    const settingsResponse = await fetch("/api/settings");
    if (settingsResponse.ok) setSettings(await readJson<PublicSettings>(settingsResponse));
  }

  async function openPreview(card: ClusterCard) {
    setPreview({
      title: card.title,
      description: card.summary || "Загружаю описание…",
      retelling: "Готовлю короткий пересказ…",
    });
    const response = await fetch(`/api/story/${card.id}/preview`, { method: "POST" });
    const data = (await response.json()) as {
      title?: string;
      description?: string;
      retelling?: string;
      error?: string;
    };
    if (!response.ok) {
      setPreview({
        title: card.title,
        description: card.summary || "Краткого описания в ленте нет.",
        retelling: data.error || "Пересказ сейчас не получился.",
      });
      return;
    }
    setPreview({
      title: data.title || card.title,
      description: data.description || card.summary || "Краткого описания в ленте нет.",
      retelling: data.retelling || "",
    });
  }

  async function openStory(card: ClusterCard) {
    setStoryLoading(true);
    setStory(null);
    const cacheKey = `svodka-story-${card.id}`;
    try {
      const response = await fetch(`/api/story/${card.id}`);
      const data = (await response.json()) as StoryPayload & { error?: string };
      if (!response.ok || !data.articles) {
        throw new Error(data.error || "Новость не открылась.");
      }
      setStory(data);
      window.localStorage.setItem(cacheKey, JSON.stringify(data));
      setCards((current) =>
        current.map((item) => (item.id === card.id ? { ...item, viewed: true } : item)),
      );
    } catch (error) {
      const cached = window.localStorage.getItem(cacheKey);
      if (cached) {
        setStory(JSON.parse(cached) as StoryPayload);
        setStatus("Сеть недоступна. Показан сохранённый текст этой новости.");
      } else {
        setStatus(error instanceof Error ? error.message : "Новость не открылась.");
      }
    } finally {
      setStoryLoading(false);
    }
  }

  async function reloadSaved() {
    const response = await fetch("/api/saved");
    const data = await readJson<{ bookmarks?: BookmarkRecord[]; watches?: WatchView[]; error?: string }>(response);
    if (!response.ok) throw new Error(data.error || "Сохранённое не загрузилось");
    setBookmarks(data.bookmarks || []);
    setWatches(data.watches || []);
  }

  async function toggleBookmark(card: ClusterCard) {
    const saved = bookmarks.some((item) => item.cardId === card.id);
    const response = await fetch("/api/saved", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(saved ? { unbookmark: card.id } : { bookmark: { cardId: card.id, title: card.title } }),
    });
    if (!response.ok) {
      setStatus("Закладку сохранить не удалось.");
      return;
    }
    await reloadSaved();
    setStatus(saved ? "Закладка снята." : "Новость сохранена в закладки.");
  }

  async function startWatch(card: ClusterCard, kind: WatchKind) {
    const response = await fetch("/api/saved", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ watch: { kind, cardId: card.id, title: card.title } }),
    });
    if (!response.ok) {
      setStatus("Слежение включить не удалось.");
      return;
    }
    setWatchCard(null);
    await reloadSaved();
    setStatus(kind === "story" ? "Слежу за этим сюжетом." : "Слежу за новостями по этой теме.");
  }

  async function stopWatch(id: string) {
    const response = await fetch("/api/saved", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ unwatch: id }),
    });
    if (!response.ok) {
      setStatus("Слежение снять не удалось.");
      return;
    }
    await reloadSaved();
  }

  function onPointerDown(card: ClusterCard) {
    held.current = false;
    holdTimer.current = window.setTimeout(() => {
      held.current = true;
      void openPreview(card);
    }, 480);
  }

  function onPointerUp(card: ClusterCard) {
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
    if (!held.current) void openStory(card);
  }

  async function runAiButton() {
    const action: AiButtonAction = settings?.aiButton || "important";
    if (action === "unread") {
      setFilters((current) => ({ ...current, unreadOnly: true, sort: "fresh" }));
      setStatus("Показаны непросмотренные новости.");
      return;
    }
    if (action === "attention") {
      setFilters((current) => ({ ...current, attentionOnly: true, sort: "important" }));
      setStatus("Показаны материалы с пометкой «Обратите внимание».");
      return;
    }
    if (action === "smart") {
      setFilters((current) => ({ ...current, sort: "important", unreadOnly: true }));
      setStatus("Умная подборка: сначала непросмотренное и заметное.");
      return;
    }
    setFilters((current) => ({ ...current, recency: "today", sort: "important" }));
    setStatus("Показаны самые важные свежие новости за сегодня.");
  }

  const view = filters.view || "feed";
  const viewTitle = VIEWS.find((item) => item.id === view)?.label || "Лента";

  function openShelf(id: FeedView) {
    setTab("feed");
    setFilters((current) => ({
      ...current,
      view: id,
      lane: "main",
      topics: [],
      tags: [],
      countries: [],
      sources: [],
      mode: null,
      interests: [],
      interestSubs: [],
    }));
  }

  function openFeed() {
    setTab("feed");
    if (view !== "feed") setFilters((current) => ({ ...current, view: "feed" }));
    void loadFeed();
  }

  function openSettings() {
    setSettingsOpen(true);
    void fetch("/api/settings")
      .then((response) => readJson<PublicSettings>(response))
      .then((data) => setSettings(data))
      .catch(() => undefined);
  }

  return (
    <div className="news-shell">
      <DesktopChrome />
      <AndroidUpdate />
      <aside className="desktop-rail">
        <strong className="rail-brand">Сводка</strong>
        <nav className="rail-nav" aria-label="Разделы">
          <button className={tab === "feed" && view === "feed" ? "rail-link active" : "rail-link"} onClick={openFeed}>
            <Newspaper size={18} /> Лента
          </button>
          <button className={tab === "events" ? "rail-link active" : "rail-link"} onClick={() => setTab("events")}>
            <CalendarDays size={18} /> Афиша
          </button>
          <button className={tab === "chat" ? "rail-link active" : "rail-link"} onClick={() => setTab("chat")}>
            <MessageSquare size={18} /> Чат ИИ
          </button>
        </nav>
        <nav className="rail-nav" aria-label="Сохранённое">
          {VIEWS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={tab === "feed" && view === id ? "rail-link active" : "rail-link"}
              onClick={() => openShelf(id)}
            >
              <Icon size={18} /> {label}
            </button>
          ))}
        </nav>
        <button className="rail-link rail-settings" onClick={openSettings}>
          <Settings size={18} /> Настройки
        </button>
      </aside>
      {tab === "feed" && !settingsOpen ? (
      <header className="topbar">
        <div className="brand topbar-brand">
          <strong>Сводка</strong>
        </div>
        <div className="desktop-page-title">
          <strong>{viewTitle}</strong>
          <span>материалы выбранных изданий</span>
        </div>
        <div className="top-actions">
          <button className="icon-btn" onClick={() => void runAiButton()} aria-label="Действие ИИ" title="Действие ИИ">
            <Sparkles size={20} />
          </button>
          <button
            className="icon-btn"
            onClick={() => void refresh(refreshScopeOf(query))}
            aria-label="Обновить"
            title="Обновить"
          >
            <RefreshCw size={20} />
          </button>
          <button className="icon-btn topbar-settings" onClick={openSettings} aria-label="Настройки">
            <Settings size={20} />
          </button>
          <button
            className="filter-btn"
            onClick={() => {
              setDraft(filters);
              setFilterOpen(true);
            }}
          >
            <SlidersHorizontal size={16} />
            Фильтр
            {activeFilters(filters, []).length ? <span>{activeFilters(filters, []).length}</span> : null}
          </button>
        </div>
      </header>
      ) : null}

      <div className={tab === "feed" ? "feed-pane" : "feed-pane is-hidden"}>
      <div className="quick-row mode-row">
        <button
          className={(!filters.view || filters.view === "feed") && filters.shelf !== "interests" ? "chip active" : "chip"}
          onClick={() =>
            setFilters((current) => ({
              ...current,
              view: "feed",
              shelf: "news",
              lane: "main",
              interests: [],
              interestSubs: [],
              recency: current.shelf === "interests" ? "today" : current.recency,
            }))
          }
        >
          Новости
        </button>
        <button
          className={(!filters.view || filters.view === "feed") && filters.shelf === "interests" ? "chip active" : "chip"}
          onClick={() =>
            setFilters((current) => ({
              ...current,
              view: "feed",
              shelf: "interests",
              lane: "main",
              mode: null,
              topics: [],
              tags: [],
              recency: current.shelf === "interests" ? current.recency : "week",
            }))
          }
        >
          Интересы
        </button>
        {VIEWS.map(({ id, label }) => (
          <button
            key={id}
            className={view === id ? "chip view-chip active" : "chip view-chip"}
            onClick={() => openShelf(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {status ? <p className="status-line" role="status">{status}</p> : null}
      {activeFilters(filters, settings?.sources || []).length ? (
        <div className="quick-row" aria-label="Включённые фильтры">
          {activeFilters(filters, settings?.sources || []).map((item) => (
            <button
              key={item.label}
              className="chip applied"
              aria-label={`Убрать фильтр: ${item.label}`}
              onClick={() => setFilters((current) => ({ ...current, ...item.clear }))}
            >
              {item.label} <X size={14} />
            </button>
          ))}
        </div>
      ) : null}

      <div className="feed-wrap">
        <div
          className="feed"
          id="news-feed"
          ref={feedRef}
          onScroll={(event) => {
            const node = event.currentTarget;
            if (node.scrollTop + node.clientHeight < node.scrollHeight - 700) return;
            if (loadingMore.current || !hasMoreRef.current) return;
            loadingMore.current = true;
            const offset = cardsRef.current.length;
            void fetch(`/api/feed?${queryRef.current}&offset=${offset}&limit=24`)
              .then(async (response) => {
                const data = await readJson<{ cards: ClusterCard[]; hasMore?: boolean; error?: string }>(response);
                if (!response.ok) throw new Error(data.error || "Лента не загрузилась");
                setCards((current) => {
                  const seen = new Set(current.map((card) => card.id));
                  return [...current, ...data.cards.filter((card) => !seen.has(card.id))];
                });
                setHasMore(Boolean(data.hasMore));
              })
              .catch(() => undefined)
              .finally(() => {
                loadingMore.current = false;
              });
          }}
        >
          {loading || loadedQuery !== query ? <p className="empty">Собираю свежие материалы…</p> : null}
          {error && loadedQuery === query ? <p className="empty error">{error}</p> : null}
          {filters.view === "watch" ? (
            <div className="watch-list">
              {watches.length === 0 ? (
                <p className="empty">Пока ничего не отслеживается. На карточке нажмите «Следить».</p>
              ) : null}
              {watches
                .filter((watch) => !filters.watchKind || watch.kind === filters.watchKind)
                .map((watch) => (
                <section key={watch.id} className="watch-card">
                  <div className="watch-head">
                    <div>
                      <strong>{watch.title}</strong>
                      <p className="muted">{watch.kind === "story" ? "Сюжет" : "Тема"} · обновлений: {watch.updates.length}</p>
                    </div>
                    <button className="text-btn" onClick={() => void stopWatch(watch.id)}>
                      Снять
                    </button>
                  </div>
                  {watch.updates.length === 0 ? (
                    <p className="muted">Новых материалов по этому следу пока нет.</p>
                  ) : (
                    <ol className="watch-timeline">
                      {watch.updates.map((update) => (
                        <li key={`${watch.id}-${update.id}-${update.publishedAt}`}>
                          <button
                            className="watch-update"
                            onClick={() =>
                              void openStory({
                                id: update.id,
                                title: update.title,
                                titleOriginal: update.title,
                                summary: update.summary,
                                imageUrl: null,
                                publishedAt: update.publishedAt,
                                sources: [{ id: update.sourceName, name: update.sourceName }],
                                articleIds: [],
                                topics: [],
                                tags: [],
                                interests: [],
                                countries: [],
                                modes: [],
                                attention: false,
                                viewed: false,
                                translated: false,
                                multiSource: false,
                                hasOrigin: false,
                                language: "ru",
                                opinion: false,
                              })
                            }
                          >
                            <span>{formatTime(update.publishedAt)} · {update.sourceName}</span>
                            <strong>{update.title}</strong>
                            {update.summary ? <em>{update.summary}</em> : null}
                          </button>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              ))}
            </div>
          ) : null}
          {filters.view !== "watch" && loadedQuery === query && !loading && !error && cards.length === 0 ? (
            <p className="empty">
              {filters.view === "bookmarks"
                ? "Закладок пока нет. На карточке нажмите «В закладки»."
                  : filters.lane === "platforms"
                    ? "На площадках пока пусто. Обновите ленту или смените период. Мусорные заголовки сюда не попадают."
                    : filters.shelf === "interests"
                      ? "По этим интересам пока пусто. Обновите ленту или смените период."
                      : "По этим фильтрам новостей нет. Смените период или обновите ленту."}
            </p>
          ) : null}
          {view === "feed" && filters.shelf !== "interests" && filters.lane !== "platforms" && !filters.mode ? (
            <TodayStrip
              version={cards[0]?.id || ""}
              onOpen={(item) => openStory(item.card)}
            />
          ) : null}
          <div className="card-grid">
            {filters.view !== "watch" ? (loadedQuery === query ? cards : []).map((card) => (
              <article
                key={card.id}
                className={[
                  "news-card",
                  safeImageUrl(card.imageUrl) ? "" : "no-photo",
                  card.viewed ? "viewed" : "",
                ].join(" ")}
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && event.target === event.currentTarget) void openStory(card);
                }}
                onPointerDown={() => onPointerDown(card)}
                onPointerUp={() => onPointerUp(card)}
                onPointerLeave={() => {
                  if (holdTimer.current) window.clearTimeout(holdTimer.current);
                }}
              >
                <div className="card-photo">
                  {safeImageUrl(card.imageUrl) ? (
                    <img src={safeImageUrl(card.imageUrl) || ""} alt="" loading="lazy" decoding="async" />
                  ) : null}
                </div>
                <div className="card-body">
                  <div className="card-statuses">
                    {card.attention ? (
                      <span className="hot">
                        <Flame size={12} /> Обратите внимание
                      </span>
                    ) : null}
                    {card.opinion ? <span>Мнение</span> : null}
                    {card.sources.some((source) => source.id === "panorama") ? <span>Сатира</span> : null}
                  </div>
                  <h2>{card.title}</h2>
                  {card.summary ? <p className="card-summary">{card.summary}</p> : null}
                  {filters.shelf === "interests" && card.interests?.length ? (
                    <p className="card-tags">
                      {card.interests.slice(0, 2).map((tag) => INTEREST_LABELS[tag]).join(", ")}
                    </p>
                  ) : card.tags?.length ? (
                    <p className="card-tags">
                      {card.tags.slice(0, 2).map((tag) => `#${TAG_LABELS[tag]}`).join(" ")}
                    </p>
                  ) : null}
                  <div className="card-meta">
                    <span>
                      <SourceMarks sources={card.sources} />
                      {sourceLine(card.sources)}
                    </span>
                    <span>{formatTime(card.publishedAt)}</span>
                    {card.translated ? <span>Перевод</span> : null}
                    {card.language !== "ru" && !card.translated ? <span>Без перевода</span> : null}
                    {card.hasOrigin ? <span>Есть источник</span> : null}
                    {card.viewed ? (
                      <span>
                        <Eye size={13} /> Просмотрено
                      </span>
                    ) : null}
                  </div>
                </div>
                <div
                  className="card-tools"
                  onPointerDown={(event) => event.stopPropagation()}
                  onPointerUp={(event) => event.stopPropagation()}
                  onClick={(event) => event.stopPropagation()}
                >
                  <button className="card-tool" aria-label="Скрыть" title="Скрыть" onClick={() => setHideTarget(card)}>
                    <EyeOff size={18} />
                  </button>
                  <button
                    className="card-tool"
                    aria-label="В закладки"
                    title={bookmarks.some((item) => item.cardId === card.id) ? "Убрать из закладок" : "В закладки"}
                    aria-pressed={bookmarks.some((item) => item.cardId === card.id)}
                    onClick={() => void toggleBookmark(card)}
                  >
                    <Bookmark size={18} />
                  </button>
                  <button className="card-tool" aria-label="Следить" title="Следить" onClick={() => setWatchCard(card)}>
                    <Bell size={18} />
                  </button>
                </div>
              </article>
            )) : null}
          </div>
          {filters.view !== "watch" && hasMore && loadedQuery === query ? <p className="empty">Листайте ниже, чтобы открыть следующие материалы.</p> : null}
        </div>
        <FeedScrollbar feedRef={feedRef} revision={cards.length} active={tab === "feed"} />
      </div>
      </div>

      {tab === "events" ? (
        <EventsPane
          onSettings={openSettings}
        />
      ) : null}

      {tab === "chat" ? (
        <ChatDock
          hasKey={Boolean(settings?.hasKey)}
          model={settings?.model || ""}
          onSettings={openSettings}
        />
      ) : null}

      {settingsOpen && settings ? (
        <SettingsPanel
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onSaved={(next) => setSettings(next)}
        />
      ) : null}

      {settingsOpen && !settings ? (
        <div className="overlay center">
          <button className="overlay-dim" aria-label="Закрыть настройки" onClick={() => setSettingsOpen(false)} />
          <p className="empty">Загружаю настройки…</p>
        </div>
      ) : null}

      <nav className="tabbar" aria-label="Разделы">
        <button className={tab === "feed" ? "tab active" : "tab"} onClick={openFeed}>
          <i>
            <BookOpen size={20} />
          </i>
          Лента
        </button>
        <button className={tab === "events" ? "tab active" : "tab"} onClick={() => setTab("events")}>
          <i>
            <CalendarDays size={20} />
          </i>
          Афиша
        </button>
        <button className={tab === "chat" ? "tab active" : "tab"} onClick={() => setTab("chat")}>
          <i>
            <MessageSquare size={20} />
          </i>
          Чат ИИ
        </button>
      </nav>

      {filterOpen ? (
        <div className="overlay">
          <button className="overlay-dim" aria-label="Закрыть фильтр" onClick={() => setFilterOpen(false)} />
          <aside className="filter-panel">
            <div className="filter-scroll">
            <div className="filter-head">
              <h2>Фильтр</h2>
              {activeFilters(draft, []).length ? (
                <button
                  className="text-btn"
                  onClick={() =>
                    setDraft((current) => ({
                      ...EMPTY_FILTERS,
                      view: current.view,
                      shelf: current.shelf,
                      recency: defaultRecency({ ...current, lane: "main" }),
                    }))
                  }
                >
                  Сбросить
                </button>
              ) : null}
            </div>
            <p className="muted">{filterCaption(draft)}</p>
            {view === "feed" ? (
              <section>
                <h3>Раздел</h3>
                <div className="chip-row">
                  {(
                    [
                      ["Все", null, "main"],
                      ...(draft.shelf === "interests"
                        ? []
                        : [
                            ["Война на Украине", "ukraine", "main"],
                            ["Законы РФ", "laws", "main"],
                          ]),
                      ["Площадки", null, "platforms"],
                    ] as [string, FeedFilters["mode"], FeedFilters["lane"]][]
                  ).map(([label, mode, lane]) => (
                    <button
                      key={label}
                      className={
                        (draft.lane || "main") === lane && (draft.mode || null) === mode ? "chip active" : "chip"
                      }
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          mode,
                          lane,
                          recency:
                            lane === "platforms" && (current.recency === "today" || current.recency === "hour")
                              ? "week"
                              : current.recency,
                        }))
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {filterProfile(draft).recency ? (
              <section>
                <h3>Актуальность</h3>
                <div className="chip-row">
                  {RECENCY.map((item) => (
                    <button
                      key={item.id}
                      className={draft.recency === item.id ? "chip active" : "chip"}
                      onClick={() => setDraft((current) => ({ ...current, recency: item.id }))}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                {draft.recency === "custom" ? (
                  <div className="date-row">
                    <Input
                      type="datetime-local"
                      value={draft.customFrom || ""}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, customFrom: event.target.value }))
                      }
                    />
                    <Input
                      type="datetime-local"
                      value={draft.customTo || ""}
                      onChange={(event) =>
                        setDraft((current) => ({ ...current, customTo: event.target.value }))
                      }
                    />
                  </div>
                ) : null}
              </section>
            ) : null}
            {filterProfile(draft).topics ? (
              <section>
                <h3>Тема</h3>
                <div className="chip-row">
                  {TOPICS.map((item) => (
                    <button
                      key={item.id}
                      className={draft.topics.includes(item.id) ? "chip active" : "chip"}
                      onClick={() =>
                        setDraft((current) => ({ ...current, topics: toggle(current.topics, item.id) }))
                      }
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {filterProfile(draft).science ? (
              <section>
                <h3>Наука</h3>
                <div className="chip-row">
                  {SCIENCE_TAGS.map(([id, label]) => (
                    <button
                      key={id}
                      className={draft.tags.includes(id) ? "chip active" : "chip"}
                      onClick={() =>
                        setDraft((current) => ({ ...current, tags: toggle(current.tags, id) }))
                      }
                    >
                      #{label}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {filterProfile(draft).countries ? (
              <section>
                <h3>Страна</h3>
                <div className="chip-row">
                  {COUNTRIES.map((item) => (
                    <button
                      key={item.id}
                      className={draft.countries.includes(item.id) ? "chip active" : "chip"}
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          countries: toggle(current.countries, item.id),
                        }))
                      }
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {filterProfile(draft).interests ? (
              <section>
                <h3>Интерес</h3>
                <div className="chip-row">
                  {INTERESTS.map((item) => (
                    <button
                      key={item.id}
                      className={draft.interests?.includes(item.id) ? "chip active" : "chip"}
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          interests: toggle(current.interests || [], item.id),
                          interestSubs: [],
                        }))
                      }
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {filterProfile(draft).subs ? (
              <section>
                <h3>Уточнение</h3>
                <div className="chip-row">
                  {INTERESTS.find((item) => item.id === draft.interests?.[0])?.subs.map((sub) => (
                    <button
                      key={sub.id}
                      className={draft.interestSubs?.includes(sub.id) ? "chip active" : "chip"}
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          interestSubs: toggle(current.interestSubs || [], sub.id),
                        }))
                      }
                    >
                      {sub.label}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {filterProfile(draft).watchKind ? (
              <section>
                <h3>Что отслеживать</h3>
                <div className="chip-row">
                  <button
                    className={!draft.watchKind ? "chip active" : "chip"}
                    onClick={() => setDraft((current) => ({ ...current, watchKind: null }))}
                  >
                    Все
                  </button>
                  <button
                    className={draft.watchKind === "story" ? "chip active" : "chip"}
                    onClick={() => setDraft((current) => ({ ...current, watchKind: "story" }))}
                  >
                    Сюжеты
                  </button>
                  <button
                    className={draft.watchKind === "topic" ? "chip active" : "chip"}
                    onClick={() => setDraft((current) => ({ ...current, watchKind: "topic" }))}
                  >
                    Темы
                  </button>
                </div>
              </section>
            ) : null}
            {draft.lane === "platforms" && (!draft.view || draft.view === "feed") ? (
              <p className="muted">Площадки уже очищены от пустых, рекламных и крикливых заголовков.</p>
            ) : null}
            {filterProfile(draft).sources ? (
              <section>
                <h3>Источники</h3>
                <div className="chip-row">
                  {sourcesForFilter(settings?.sources || [], draft).map((source) => (
                    <button
                      key={source.id}
                      className={draft.sources.includes(source.id) ? "chip active" : "chip"}
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          sources: toggle(current.sources, source.id),
                        }))
                      }
                    >
                      {source.name}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {filterProfile(draft).unread ? (
              <label className="check-row">
                <Switch
                  checked={draft.unreadOnly}
                  onCheckedChange={(checked) =>
                    setDraft((current) => ({ ...current, unreadOnly: Boolean(checked) }))
                  }
                />
                Только непросмотренные
              </label>
            ) : null}
            {filterProfile(draft).multi ? (
              <label className="check-row">
                <Switch
                  checked={draft.multiOnly}
                  onCheckedChange={(checked) =>
                    setDraft((current) => ({ ...current, multiOnly: Boolean(checked) }))
                  }
                />
                Только новости из нескольких изданий
              </label>
            ) : null}
            {filterProfile(draft).attention ? (
              <label className="check-row">
                <Switch
                  checked={draft.attentionOnly}
                  onCheckedChange={(checked) =>
                    setDraft((current) => ({ ...current, attentionOnly: Boolean(checked) }))
                  }
                />
                Только «Обратите внимание»
              </label>
            ) : null}
            </div>
            <div className="filter-actions">
              <Button variant="outline" className="round-btn" onClick={() => setFilterOpen(false)}>
                Назад
              </Button>
              <Button
                className="round-btn"
                onClick={() => {
                  setFilters(draft);
                  setFilterOpen(false);
                }}
              >
                Применить фильтр
              </Button>
            </div>
          </aside>
        </div>
      ) : null}

      {hideTarget ? (
        <HideSheet
          title={hideTarget.title}
          onClose={() => setHideTarget(null)}
          onChoose={(mode, idea) => {
            setHideTarget(null);
            void hideCard(hideTarget, mode, idea);
          }}
        />
      ) : null}

      {watchCard ? (
        <div className="overlay center">
          <button className="overlay-dim" aria-label="Закрыть слежение" onClick={() => setWatchCard(null)} />
          <div className="preview-card">
            <h2>Следить</h2>
            <p>{watchCard.title}</p>
            <p className="muted">Сюжет — чтобы увидеть, чем закончится именно эта новость. Тема — чтобы собирать новые материалы вокруг неё.</p>
            <div className="filter-actions">
              <Button className="round-btn" onClick={() => void startWatch(watchCard, "story")}>
                Этот сюжет
              </Button>
              <Button variant="outline" className="round-btn" onClick={() => void startWatch(watchCard, "topic")}>
                Эта тема
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {preview ? (
        <div className="overlay center">
          <button className="overlay-dim" aria-label="Закрыть" onClick={() => setPreview(null)} />
          <div className="preview-card">
            <h2>{preview.title}</h2>
            <p className="muted">Краткое описание</p>
            <p>{preview.description}</p>
            <p className="muted">Короткий пересказ</p>
            <p>{preview.retelling}</p>
            <Button className="round-btn" onClick={() => setPreview(null)}>
              Закрыть
            </Button>
          </div>
        </div>
      ) : null}

      {storyLoading || story ? (
        <div className="overlay center">
          <button
            className="overlay-dim"
            aria-label="Закрыть новость"
            onClick={() => {
              setStory(null);
              setStoryLoading(false);
            }}
          />
          <div className="story-card">
            <button
              className="icon-btn story-close"
              aria-label="Закрыть"
              onClick={() => {
                setStory(null);
                setStoryLoading(false);
              }}
            >
              <X size={20} />
            </button>
            {storyLoading ? <p>Открываю новость и готовлю перевод…</p> : null}
            {story ? (
              <>
                <h2>{story.articles[0]?.titleRu || story.articles[0]?.title}</h2>
                {watches
                  .filter((watch) => watch.title === (story.articles[0]?.titleRu || story.articles[0]?.title))
                  .map((watch) => (
                    <section key={watch.id}>
                      <h3>Как развивался сюжет</h3>
                      <ol className="watch-timeline">
                        {watch.updates.map((update) => (
                          <li key={`${watch.id}-${update.publishedAt}-${update.title}`}>
                            <span className="muted">{formatTime(update.publishedAt)} · {update.sourceName}</span>
                            <p>{update.title}</p>
                          </li>
                        ))}
                      </ol>
                    </section>
                  ))}
                {story.needsKey ? (
                  <p className="muted">
                    Текст не на русском. Чтобы перевести название, описание и статью, укажите ключ API в настройках.
                  </p>
                ) : null}
                {story.translationError ? <p className="error">{story.translationError}</p> : null}
                {story.articles.map((article) => (
                  <section key={article.id} className="story-source">
                    <h3>{article.sourceName}</h3>
                    <p className="muted">{formatTime(article.publishedAt)}</p>
                    {story.articles.length > 1 ? (
                      <p>
                        <strong>{article.titleRu || article.title}</strong>
                      </p>
                    ) : null}
                    <Paragraphs text={article.bodyRu || article.body || article.summaryRu || article.summary} />
                    {!article.body && !article.bodyRu ? (
                      <p className="muted">
                        Полный текст страница не отдала. Показано описание из ленты, материал можно открыть по ссылке.
                      </p>
                    ) : null}
                    {article.titleRu && article.language !== "ru" ? (
                      <details className="original">
                        <summary>Показать оригинал</summary>
                        <p>{article.title}</p>
                        <Paragraphs text={article.body || article.summary} />
                      </details>
                    ) : null}
                    <a href={article.url} target="_blank" rel="noreferrer">
                      Открыть материал
                    </a>
                    {article.also?.length ? (
                      <p className="muted">
                        Ещё у этого издания:{" "}
                        {article.also.map((item, index) => (
                          <span key={item.url}>
                            {index ? " · " : ""}
                            <a href={item.url} target="_blank" rel="noreferrer">
                              {item.title}
                            </a>
                          </span>
                        ))}
                      </p>
                    ) : null}
                  </section>
                ))}
                <section>
                  <h3>В чём разница</h3>
                  <Paragraphs text={story.differences} />
                </section>
                <section>
                  <h3>Первоисточник</h3>
                  <p>{story.origin.note}</p>
                  <a href={story.origin.url} target="_blank" rel="noreferrer">
                    {story.origin.sourceName}
                  </a>
                </section>
              </>
            ) : null}
          </div>
        </div>
      ) : null}

    </div>
  );
}

function readFeedCache(query: string): { cards: ClusterCard[]; hasMore: boolean } | null {
  const key = `svodka-feed:${query}`;
  for (const store of [sessionStorage, localStorage]) {
    try {
      const raw = store.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { at?: number; cards?: ClusterCard[]; hasMore?: boolean };
      if (!parsed.at || Date.now() - parsed.at > 30 * 60 * 1000 || !Array.isArray(parsed.cards)) continue;
      return { cards: parsed.cards, hasMore: Boolean(parsed.hasMore) };
    } catch {
      // A broken cache entry should not block the next store.
    }
  }
  return null;
}

function writeFeedCache(query: string, cards: ClusterCard[], hasMore: boolean) {
  const payload = JSON.stringify({ at: Date.now(), cards, hasMore });
  try {
    sessionStorage.setItem(`svodka-feed:${query}`, payload);
  } catch {
    // A full session store should not block the feed.
  }
  try {
    localStorage.setItem(`svodka-feed:${query}`, payload);
  } catch {
    // A full local store should not block the feed.
  }
}

function refreshScopeOf(query: string): "all" | "interests" | "platforms" {
  if (query.includes("lane=platforms")) return "platforms";
  if (query.includes("shelf=interests")) return "interests";
  return "all";
}

function filterCaption(filters: FeedFilters): string {
  if (filters.view === "bookmarks") return "Закладки";
  if (filters.view === "watch") return "Слежение";
  if (filters.lane === "platforms" && filters.shelf === "interests") return "Площадки в интересах";
  if (filters.lane === "platforms") return "Площадки в новостях";
  if (filters.shelf === "interests" && filters.interests?.length === 1) {
    return INTERESTS.find((item) => item.id === filters.interests?.[0])?.label || "Лента интересов";
  }
  if (filters.shelf === "interests") return "Лента интересов";
  if (filters.mode === "ukraine") return "Война на Украине";
  if (filters.mode === "laws") return "Законы РФ";
  return "Обычные новости";
}

function filterProfile(filters: FeedFilters) {
  const view = filters.view || "feed";
  const news = view === "feed" && filters.shelf !== "interests";
  const interests = view === "feed" && filters.shelf === "interests";
  const platforms = view === "feed" && filters.lane === "platforms";
  return {
    recency: view === "feed",
    topics: news && !filters.mode,
    science: news && !filters.mode,
    countries: news && filters.mode !== "laws",
    interests: interests,
    subs:
      interests &&
      !platforms &&
      filters.interests?.length === 1 &&
      Boolean(INTERESTS.find((item) => item.id === filters.interests?.[0])?.subs.length),
    sources: view === "feed" || view === "bookmarks",
    unread: view !== "watch",
    multi: news && !platforms,
    attention: news,
    watchKind: view === "watch",
  };
}

function sourcesForFilter(sources: SourceDef[], filters: FeedFilters): SourceDef[] {
  return sources.filter((source) => {
    if (filters.view === "bookmarks") return true;
    if (filters.lane === "platforms") {
      if (source.shelf !== "platform") return false;
      if (filters.shelf === "interests") return source.id !== "dzen-politics";
      return source.id !== "dzen-culture";
    }
    if (filters.shelf === "interests") {
      if (source.shelf !== "interest") return false;
      if (!filters.interests?.length || !source.interests?.length) return true;
      return source.interests.some((item) => filters.interests?.includes(item));
    }
    return source.shelf !== "interest" && source.shelf !== "platform";
  });
}

function defaultRecency(filters: FeedFilters): Recency {
  return filters.shelf === "interests" || filters.lane === "platforms" ? "week" : "today";
}

/** Filters that change the current feed, each with the patch that removes it. */
function activeFilters(filters: FeedFilters, sources: SourceDef[]): { label: string; clear: Partial<FeedFilters> }[] {
  const profile = filterProfile(filters);
  const found: { label: string; clear: Partial<FeedFilters> }[] = [];
  const feed = (filters.view || "feed") === "feed";
  const labels = <T extends string>(ids: T[], list: { id: T; label: string }[]) =>
    ids.map((id) => list.find((item) => item.id === id)?.label || id).join(", ");
  if (feed && filters.lane === "platforms") {
    found.push({ label: "Площадки", clear: { lane: "main", recency: defaultRecency({ ...filters, lane: "main" }) } });
  }
  if (feed && filters.mode) {
    found.push({ label: filters.mode === "ukraine" ? "Война на Украине" : "Законы РФ", clear: { mode: null } });
  }
  if (profile.recency && filters.recency !== defaultRecency(filters)) {
    found.push({ label: labels([filters.recency], RECENCY), clear: { recency: defaultRecency(filters) } });
  }
  if (profile.topics && filters.topics.length) {
    found.push({ label: labels(filters.topics, TOPICS), clear: { topics: [] } });
  }
  if (profile.science && filters.tags.length) {
    found.push({ label: filters.tags.map((tag) => `#${TAG_FILTER_LABELS[tag]}`).join(" "), clear: { tags: [] } });
  }
  if (profile.countries && filters.countries.length) {
    found.push({ label: labels(filters.countries, COUNTRIES), clear: { countries: [] } });
  }
  if (profile.interests && filters.interests?.length) {
    found.push({ label: labels(filters.interests, INTERESTS), clear: { interests: [], interestSubs: [] } });
  }
  if (profile.subs && filters.interestSubs?.length) {
    const subs = INTERESTS.flatMap((item) => item.subs);
    found.push({ label: labels(filters.interestSubs, subs), clear: { interestSubs: [] } });
  }
  if (profile.sources && filters.sources.length) {
    const names = filters.sources.map((id) => sources.find((source) => source.id === id)?.name || id);
    found.push({
      label: names.length > 2 ? `Источники: ${names.length}` : names.join(", "),
      clear: { sources: [] },
    });
  }
  if (profile.unread && filters.unreadOnly) found.push({ label: "Непросмотренные", clear: { unreadOnly: false } });
  if (profile.multi && filters.multiOnly) found.push({ label: "Несколько изданий", clear: { multiOnly: false } });
  if (profile.attention && filters.attentionOnly) {
    found.push({ label: "Обратите внимание", clear: { attentionOnly: false } });
  }
  if (feed && filters.sort === "important") found.push({ label: "Сначала важное", clear: { sort: "fresh" } });
  if (profile.watchKind && filters.watchKind) {
    found.push({ label: filters.watchKind === "story" ? "Сюжеты" : "Темы", clear: { watchKind: null } });
  }
  return found;
}

function Paragraphs({ text }: { text: string }) {
  return toParagraphs(text).map((paragraph, index) => <p key={index}>{paragraph}</p>);
}

function SettingsPanel({
  settings,
  onClose,
  onSaved,
}: {
  settings: PublicSettings;
  onClose: () => void;
  onSaved: (settings: PublicSettings) => void;
}) {
  const [provider, setProvider] = useState<PublicSettings["provider"]>(
    settings.provider === "custom" ? "openai" : settings.provider,
  );
  const [model, setModel] = useState(settings.model);
  const [apiKey, setApiKey] = useState("");
  const [aiButton, setAiButton] = useState(settings.aiButton);
  const [refreshMinutes, setRefreshMinutes] = useState(settings.refreshMinutes);
  const [attentionEnabled, setAttentionEnabled] = useState(settings.attentionEnabled);
  const [learnHidden, setLearnHidden] = useState(settings.learnHidden);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const hidden = settings.hidden || [];
  const [sources, setSources] = useState(settings.sources);
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [sourceQuery, setSourceQuery] = useState("");
  const [section, setSection] = useState<"ai" | "feed" | "sources">("ai");
  const [error, setError] = useState("");
  const visibleSources = sources.filter((source) =>
    `${source.name} ${source.note || ""}`.toLowerCase().includes(sourceQuery.trim().toLowerCase()),
  );

  async function save() {
    setError("");
    setSaved(false);
    setSaving(true);
    try {
      await sendSettings();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось сохранить");
    } finally {
      setSaving(false);
    }
  }

  async function sendSettings() {
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        provider,
        model,
        apiKey: apiKey || undefined,
        aiButton,
        refreshMinutes,
        attentionEnabled,
        learnHidden,
        sources: sources.map((source) => ({ id: source.id, enabled: source.enabled })),
      }),
    });
    const data = await readJson<PublicSettings & { error?: string }>(response);
    if (!response.ok) {
      setError(data.error || "Не удалось сохранить");
      return;
    }
    onSaved(data);
    setApiKey("");
    setSaved(true);
  }

  async function restoreHidden(id: string) {
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ restoreId: id }),
    });
    const data = await readJson<PublicSettings & { error?: string }>(response);
    if (!response.ok) {
      setError(data.error || "Не удалось вернуть новость");
      return;
    }
    onSaved(data);
  }

  async function resetLearning() {
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clearLearning: true }),
    });
    if (response.ok) onSaved(await readJson<PublicSettings>(response));
  }

  async function addSource() {
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ addSource: { name: newName, feedUrl: newUrl } }),
    });
    const data = (await response.json()) as PublicSettings;
    setSources(data.sources);
    onSaved(data);
    setNewName("");
    setNewUrl("");
  }

  return (
    <div className="overlay center">
      <button className="overlay-dim" aria-label="Закрыть настройки" onClick={onClose} />
      <div className="settings-card">
        <div className="settings-head">
          <h2>Настройки</h2>
          <button className="icon-btn settings-close" onClick={onClose} aria-label="Закрыть настройки">
            ×
          </button>
        </div>
        {typeof window !== "undefined" &&
        !(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() ? (
          <p className="apk-download">
            Версия для телефона:{" "}
            <a href="https://github.com/alexandrsukh12352-cmyk/News_APP/releases/latest" target="_blank" rel="noreferrer">
              Svodka.apk в последнем релизе
            </a>
            . Откройте файл на телефоне и разрешите установку.
          </p>
        ) : null}
        <div className="settings-tabs">
          <button className={section === "ai" ? "chip active" : "chip"} onClick={() => setSection("ai")}>
            ИИ
          </button>
          <button className={section === "feed" ? "chip active" : "chip"} onClick={() => setSection("feed")}>
            Лента
          </button>
          <button className={section === "sources" ? "chip active" : "chip"} onClick={() => setSection("sources")}>
            Источники
          </button>
        </div>
        <div className="settings-body">
          {section === "ai" ? (
            <>
              <Label>Провайдер</Label>
              <select
                value={provider}
                onChange={(event) => {
                  const next = event.target.value as PublicSettings["provider"];
                  setProvider(next);
                  if (next === "deepseek" && (model.startsWith("gpt-") || model === "deepseek-chat")) setModel("deepseek-flash");
                }}
              >
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
                <option value="google">Google</option>
                <option value="xai">xAI</option>
                <option value="openrouter">OpenRouter</option>
                <option value="deepseek">DeepSeek</option>
              </select>
              <Label>Модель</Label>
              <Input value={model} onChange={(event) => setModel(event.target.value)} />
              <Label>Ключ API {settings.hasKey ? `(сохранён ${settings.keyHint})` : ""}</Label>
              <Input
                type="password"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder="Вставьте ключ. Пустое поле оставит прежний."
              />
              <Label>Кнопка ИИ на главном экране</Label>
              <select value={aiButton} onChange={(event) => setAiButton(event.target.value as AiButtonAction)}>
                <option value="important">Самые важные свежие новости</option>
                <option value="smart">Умная фильтрация</option>
                <option value="unread">Только непросмотренные</option>
                <option value="attention">Только «Обратите внимание»</option>
              </select>
            </>
          ) : null}
          {section === "feed" ? (
            <>
              <Label>Обновление ленты, минуты</Label>
              <Input
                type="number"
                value={refreshMinutes}
                onChange={(event) => setRefreshMinutes(Number(event.target.value))}
              />
              <label className="check-row">
                <Switch checked={attentionEnabled} onCheckedChange={(checked) => setAttentionEnabled(Boolean(checked))} />
                Помечать острые новости
              </label>
              <label className="check-row">
                <Switch checked={learnHidden} onCheckedChange={(checked) => setLearnHidden(Boolean(checked))} />
                Учитывать скрытые новости
              </label>
              <p className="muted">
                Верните новость, и она перестанет влиять на ленту.{" "}
                {hidden.some((item) => item.mode !== "one") ? (
                  <button className="text-btn" onClick={() => void resetLearning()}>
                    Не скрывать похожие ни для одной
                  </button>
                ) : null}
              </p>
              {hidden.length ? (
                <div className="hidden-list">
                  <h3>Скрытые новости</h3>
                  {hidden.map((item) => (
                    <div key={item.id} className="check-row">
                      <span>
                        {item.title}
                        {item.mode !== "one" ? (
                          <small>
                            {item.mode === "topic" ? `вся тема${item.topic ? ` «${item.topic}»` : ""}` : "и похожие"}:{" "}
                            {item.words.join(", ")}
                          </small>
                        ) : null}
                      </span>
                      <Button variant="outline" onClick={() => void restoreHidden(item.id)}>
                        Вернуть
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted">Скрытых новостей пока нет.</p>
              )}
            </>
          ) : null}
          {section === "sources" ? (
            <>
              <Input
                value={sourceQuery}
                onChange={(event) => setSourceQuery(event.target.value)}
                placeholder="Найти издание"
              />
              <div className="source-list">
                {visibleSources.map((source) => (
                  <label key={source.id} className="check-row">
                    <Switch
                      checked={source.enabled}
                      onCheckedChange={(checked) =>
                        setSources((current) =>
                          current.map((item) =>
                            item.id === source.id ? { ...item, enabled: Boolean(checked) } : item,
                          ),
                        )
                      }
                    />
                    <span>
                      {source.name}
                      {source.note ? <small>{source.note}</small> : null}
                    </span>
                  </label>
                ))}
                {visibleSources.length === 0 ? <p className="muted">Такого издания в списке нет.</p> : null}
              </div>
              <div className="date-row">
                <Input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Название издания" />
                <Input value={newUrl} onChange={(event) => setNewUrl(event.target.value)} placeholder="Адрес RSS" />
                <Button variant="outline" onClick={() => void addSource()}>
                  Добавить
                </Button>
              </div>
            </>
          ) : null}
        </div>
        {error ? <p className="error">{error}</p> : null}
        {saved ? <p className="muted">Сохранено</p> : null}
        <div className="filter-actions">
          <Button variant="outline" className="round-btn settings-cancel" onClick={onClose}>
            Закрыть
          </Button>
          <Button className="round-btn" onClick={() => void save()} disabled={saving}>
            {saving ? "Сохраняю…" : "Сохранить"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function formatTokens(value: number): string {
  return new Intl.NumberFormat("ru-RU").format(value);
}

function ChatDock({
  hasKey,
  model,
  onSettings,
}: {
  hasKey: boolean;
  model: string;
  onSettings: () => void;
}) {
  const [threadId, setThreadId] = useState("main");
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [usage, setUsage] = useState<ChatUsageView | null>(null);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<AgentMode>("chat");
  const [complexity, setComplexity] = useState<Complexity>("normal");
  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const current = threads.find((thread) => thread.id === threadId);

  function applyChat(data: {
    threads?: ChatThread[];
    messages?: ChatMessage[];
    usage?: ChatUsageView;
    error?: string;
  }) {
    if (data.threads) setThreads(data.threads);
    if (data.messages) setMessages(data.messages);
    if (data.usage) setUsage(data.usage);
  }

  useEffect(() => {
    void fetch(`/api/chat?thread=${threadId}`)
      .then((response) =>
        readJson<{ threads: ChatThread[]; messages: ChatMessage[]; usage?: ChatUsageView }>(response),
      )
      .then((data) => {
        applyChat(data);
        if (data.threads?.length && !data.threads.some((thread) => thread.id === threadId)) {
          setThreadId(data.threads[0].id);
        }
      })
      .catch(() => undefined);
  }, [threadId]);

  useEffect(() => {
    const node = logRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, busy]);

  async function send() {
    if (!text.trim() || busy) return;
    const outgoing = text.trim();
    setBusy(true);
    setText("");
    setMessages((currentMessages) => [
      ...currentMessages,
      {
        id: `local-${Date.now()}`,
        role: "user",
        content: outgoing,
        createdAt: new Date().toISOString(),
      },
    ]);
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        threadId,
        message: outgoing,
        mode,
        complexity,
        model,
      }),
    });
    const data = await readJson<{
      threads?: ChatThread[];
      messages?: ChatMessage[];
      usage?: ChatUsageView;
      error?: string;
    }>(response);
    applyChat(data);
    if (!response.ok && data.error && !data.messages) {
      setMessages((currentMessages) => [
        ...currentMessages,
        {
          id: `limit-${Date.now()}`,
          role: "assistant",
          content: data.error || "Слишком много запросов к чату. Подождите немного.",
          createdAt: new Date().toISOString(),
        },
      ]);
    }
    setBusy(false);
  }

  async function createChat() {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "create", mode }),
    });
    const data = await readJson<{
      threads?: ChatThread[];
      messages?: ChatMessage[];
      usage?: ChatUsageView;
    }>(response);
    applyChat(data);
    if (data.threads?.[0]) setThreadId(data.threads[0].id);
    setHistoryOpen(false);
  }

  async function removeChat(id: string) {
    const response = await fetch(`/api/chat?thread=${encodeURIComponent(id)}`, { method: "DELETE" });
    const data = await readJson<{
      threads?: ChatThread[];
      messages?: ChatMessage[];
      usage?: ChatUsageView;
    }>(response);
    applyChat(data);
    if (data.threads?.[0]) setThreadId(data.threads[0].id);
  }

  return (
    <section className="chat-shell">
      <aside className={historyOpen ? "chat-history open" : "chat-history"}>
        <div className="chat-history-head">
          <strong>Чаты</strong>
          <button className="text-btn" onClick={() => void createChat()}>
            Новый
          </button>
        </div>
        <div className="chat-history-list">
          {threads.map((thread) => (
            <div key={thread.id} className={thread.id === threadId ? "chat-history-item active" : "chat-history-item"}>
              <button
                className="chat-history-open"
                onClick={() => {
                  setThreadId(thread.id);
                  setHistoryOpen(false);
                }}
              >
                {thread.parentId ? `Подчат: ${thread.title}` : thread.title}
              </button>
              <button className="chat-history-delete" onClick={() => void removeChat(thread.id)} aria-label="Удалить чат">
                Удалить
              </button>
            </div>
          ))}
        </div>
      </aside>
      <div className="chat-main">
        <div className="chat-toolbar">
          <button className="text-btn chat-history-toggle" onClick={() => setHistoryOpen((open) => !open)}>
            Чаты
          </button>
          <div>
            <strong>{current?.title || "Новый чат"}</strong>
            <p className="muted">
              {model || "модель из настроек"}
              {usage
                ? ` · ответ ${formatTokens(usage.last.total)} · чат ${formatTokens(usage.chat.total)} · остаток контекста ${formatTokens(usage.remainingContext)}`
                : ""}
              {usage?.balance ? ` · на счёте ${usage.balance}` : ""}
            </p>
          </div>
          <button className="icon-btn" onClick={onSettings} aria-label="Настройки">
            <Settings size={18} />
          </button>
        </div>
        <div className="chat-log" ref={logRef}>
          {!hasKey ? (
            <p className="chat-empty">Чтобы чат отвечал, укажите ключ API в настройках. Лента работает и без ключа.</p>
          ) : null}
          {!messages.length && hasKey ? (
            <p className="chat-empty">Спросите про новость, сравнение изданий или подборку статей.</p>
          ) : null}
          {messages.map((message) => (
            <article key={message.id} className={message.role === "user" ? "chat-bubble user" : "chat-bubble assistant"}>
              <span>{message.role === "user" ? "Вы" : "Сводка"}</span>
              <p>{message.content}</p>
            </article>
          ))}
          {busy ? (
            <article className="chat-bubble assistant">
              <span>Сводка</span>
              <p>Думаю…</p>
            </article>
          ) : null}
        </div>
        <div className="chat-options">
          <select aria-label="Режим ответа" value={mode} onChange={(event) => setMode(event.target.value as AgentMode)}>
            <option value="chat">Обычный ответ</option>
            <option value="deep">Глубокий поиск</option>
            <option value="science">Научные статьи</option>
            <option value="plan">План с подчатом</option>
          </select>
          <select
            aria-label="Подробность ответа"
            value={complexity}
            onChange={(event) => setComplexity(event.target.value as Complexity)}
          >
            <option value="brief">Кратко</option>
            <option value="normal">Обычно</option>
            <option value="deep">Подробно</option>
          </select>
        </div>
        <div className="chat-composer">
          <Textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
            placeholder="Напишите сообщение"
          />
          <Button className="round-btn" onClick={() => void send()} disabled={busy || !text.trim()}>
            Отправить
          </Button>
        </div>
      </div>
    </section>
  );
}
