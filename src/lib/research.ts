import { fetchText } from "./net";
import { loadFeed } from "./rss";
import { clip, stripHtml } from "./text";

export interface FoundMaterial {
  title: string;
  url: string;
  note: string;
  level: string;
}

export async function searchNews(query: string): Promise<FoundMaterial[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=ru&gl=RU&ceid=RU:ru`;
  const items = await loadFeed(url);
  return items.slice(0, 8).map((item) => ({
    title: item.title,
    url: item.url,
    note: clip(item.summary || "Краткого описания в ленте нет.", 240),
    level: "новость",
  }));
}

export async function searchScience(query: string): Promise<FoundMaterial[]> {
  const found: FoundMaterial[] = [];
  try {
    const arxiv = await fetchText(
      `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&start=0&max_results=6`,
      { accept: "application/atom+xml, application/xml, text/xml" },
    );
    const entries = [...arxiv.text.matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
    for (const entry of entries) {
      const title = stripHtml(entry[1].match(/<title>([\s\S]*?)<\/title>/)?.[1] || "");
      const url = entry[1].match(/<id>([\s\S]*?)<\/id>/)?.[1]?.trim() || "";
      const summary = stripHtml(entry[1].match(/<summary>([\s\S]*?)<\/summary>/)?.[1] || "");
      if (title && url) {
        found.push({
          title,
          url,
          note: clip(summary, 280),
          level: "для научного сообщества",
        });
      }
    }
  } catch {
    // arXiv may be unreachable; other sources can still answer.
  }

  try {
    const scholar = await fetchText(
      `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=6&fields=title,url,abstract,year,venue`,
      { accept: "application/json" },
    );
    const data = JSON.parse(scholar.text) as {
      data?: { title?: string; url?: string; abstract?: string; venue?: string; year?: number }[];
    };
    for (const paper of data.data ?? []) {
      if (!paper.title || !paper.url) continue;
      found.push({
        title: paper.title,
        url: paper.url,
        note: clip(paper.abstract || `${paper.venue || "публикация"} ${paper.year || ""}`.trim(), 280),
        level: "для научного сообщества",
      });
    }
  } catch {
    // Semantic Scholar is optional.
  }

  try {
    const popular = await searchNews(`${query} наука OR объяснение OR how`);
    for (const item of popular.slice(0, 5)) {
      found.push({ ...item, level: "научно-популярная" });
    }
  } catch {
    // News search is optional for the science mode.
  }

  const unique = new Map<string, FoundMaterial>();
  for (const item of found) {
    if (!unique.has(item.url)) unique.set(item.url, item);
  }
  return [...unique.values()].slice(0, 16);
}
