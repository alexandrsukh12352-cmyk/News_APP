import { fetchText } from "./net";
import { clip, stripHtml } from "./text";

function fromJsonLd(html: string): string | null {
  const blocks = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)];
  for (const block of blocks) {
    try {
      const data = JSON.parse(block[1]) as { articleBody?: string; description?: string } | { "@graph"?: { articleBody?: string }[] };
      const body =
        "articleBody" in data && data.articleBody
          ? data.articleBody
          : "@graph" in data
            ? data["@graph"]?.find((item) => item.articleBody)?.articleBody
            : "";
      if (body && stripHtml(body).length > 180) return clip(stripHtml(body), 12000);
    } catch {
      // Some pages ship broken JSON-LD.
    }
  }
  return null;
}

function cleanHtml(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");
}

function looksLikePageChrome(text: string) {
  return /yaContextCb|adfox|schema\.org|Купить подписку|Подписаться на рассылку|Оформите подписку|Читайте нас в MAX|защите персональных данных|window\./i.test(text);
}

function fromMarkedBlocks(html: string): string | null {
  const article = html.match(/<article\b[^>]*itemprop="articleBody"[^>]*>([\s\S]*?)<\/article>/i);
  if (article) {
    const paragraphs = [...article[1].matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((match) => stripHtml(match[1]))
      .filter((text) => text.length > 40);
    const body = clip(paragraphs.join("\n\n"), 12000);
    if (body.length > 180 && !looksLikePageChrome(body)) return body;
  }

  const texts = [...html.matchAll(/class="[^"]*article__text[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)]
    .map((match) => stripHtml(match[1]))
    .filter((text) => text.length > 40);
  if (texts.join(" ").length > 180 && !looksLikePageChrome(texts.join(" "))) return clip(texts.join("\n\n"), 12000);

  const markers = ["article-body", "article__content", "news-text", "<article"];
  for (const marker of markers) {
    const index = html.indexOf(marker);
    if (index < 0) continue;
    let chunk = html.slice(index, index + 24000);
    const stop = chunk.search(/Лента новостей|Главные темы часа|Get our flagship newsletter|Подписывайтесь/i);
    if (stop > 400) chunk = chunk.slice(0, stop);
    const text = stripHtml(chunk)
      .replace(/Image source,[\s\S]*?Image caption,\s*/gi, "")
      .replace(/^[^>]*>\s*/, "")
      .replace(/<[^>]*$/, "")
      .trim();
    if (text.length > 220) return clip(text, 12000);
  }
  return null;
}

export async function fetchArticleBody(url: string): Promise<{
  body: string | null;
  finalUrl: string;
  blocked: boolean;
}> {
  try {
    const result = await fetchText(url, {
      timeoutMs: 14000,
      maxBytes: 900_000,
      accept: "text/html,application/xhtml+xml",
    });
    if (result.status === 401 || result.status === 403 || result.status === 402) {
      return { body: null, finalUrl: result.url, blocked: true };
    }
    if (result.status >= 400) {
      return { body: null, finalUrl: result.url, blocked: false };
    }
    const rawHtml = result.text;
    const html = cleanHtml(rawHtml);
    if (html.length < 4000 && /servicepipe|captcha|проверка браузера/i.test(html)) {
      return { body: null, finalUrl: result.url, blocked: true };
    }

    const structured = fromJsonLd(rawHtml) || fromMarkedBlocks(html);
    if (structured && !looksLikePageChrome(structured)) return { body: structured, finalUrl: result.url, blocked: false };

    const paragraphs = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((match) => stripHtml(match[1]))
      .filter((text) => text.length > 60);
    const body = clip(paragraphs.slice(0, 18).join("\n\n"), 12000);
    if (body.length < 180 || looksLikePageChrome(body)) {
      return { body: null, finalUrl: result.url, blocked: false };
    }
    return { body, finalUrl: result.url, blocked: false };
  } catch {
    return { body: null, finalUrl: url, blocked: false };
  }
}
