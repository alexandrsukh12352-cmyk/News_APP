import { publicSettings, secretKey } from "./db";
import { assertPublicUrl, outboundFetch } from "./net";
import type { Complexity, ProviderId } from "./types";

export class MissingKeyError extends Error {
  constructor() {
    super("Сначала укажите ключ API в настройках.");
  }
}

function endpoint(provider: ProviderId, baseUrl: string): string {
  if (baseUrl) {
    const checked = new URL(baseUrl);
    if (checked.protocol !== "https:") throw new Error("Адрес API должен начинаться с https");
    return baseUrl.replace(/\/$/, "");
  }
  if (provider === "openai") return "https://api.openai.com/v1";
  if (provider === "xai") return "https://api.x.ai/v1";
  if (provider === "openrouter") return "https://openrouter.ai/api/v1";
  if (provider === "google") return "https://generativelanguage.googleapis.com/v1beta/openai";
  if (provider === "anthropic") return "https://api.anthropic.com/v1";
  if (provider === "deepseek") return "https://api.deepseek.com";
  return "https://api.openai.com/v1";
}

function inferProvider(key: string, configured: ProviderId): ProviderId {
  if (configured !== "openai") return configured;
  if (key.startsWith("xai-")) return "xai";
  if (key.startsWith("sk-ant-")) return "anthropic";
  if (key.startsWith("sk-or-")) return "openrouter";
  return configured;
}

function modelFor(provider: ProviderId, model: string): string {
  if (provider === "xai" && model.startsWith("gpt-")) return "grok-3-mini";
  if (provider === "anthropic" && model.startsWith("gpt-")) return "claude-sonnet-4-5";
  if (provider === "google" && model.startsWith("gpt-")) return "gemini-2.5-flash";
  if (provider === "deepseek" && (model.startsWith("gpt-") || !model.trim())) return "deepseek-chat";
  return model;
}

export async function completeChat(options: {
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  complexity?: Complexity;
  model?: string;
}): Promise<string> {
  const settings = await publicSettings();
  const key = await secretKey();
  if (!key) throw new MissingKeyError();
  const provider = inferProvider(key, settings.provider);
  const model = modelFor(provider, options.model || settings.model);
  const temperature =
    options.complexity === "brief" ? 0.2 : options.complexity === "deep" ? 0.4 : 0.3;
  const maxTokens =
    options.complexity === "brief" ? 500 : options.complexity === "deep" ? 2200 : 1200;

  if (provider === "anthropic") {
    const target = await assertPublicUrl(`${endpoint("anthropic", settings.baseUrl)}/messages`);
    const response = await outboundFetch(target.toString(), {
      method: "POST",
      redirect: "error",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        system: options.system,
        messages: options.messages,
      }),
    });
    const data = (await response.json()) as {
      content?: { text?: string }[];
      error?: { message?: string };
    };
    if (!response.ok) {
      throw new Error(data.error?.message || "Модель не ответила");
    }
    return data.content?.map((part) => part.text || "").join("\n").trim() || "";
  }

  const target = await assertPublicUrl(`${endpoint(provider, settings.baseUrl)}/chat/completions`);
  const response = await outboundFetch(target.toString(), {
    method: "POST",
    redirect: "error",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: maxTokens,
      messages: [{ role: "system", content: options.system }, ...options.messages],
    }),
  });
  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(data.error?.message || "Модель не ответила");
  }
  return data.choices?.[0]?.message?.content?.trim() || "";
}

export async function translateToRussian(text: string): Promise<string> {
  if (!text.trim()) return text;
  return completeChat({
    complexity: "brief",
    system:
      "Ты переводчик новостного приложения. Переведи текст на русский язык. Сохрани имена, цифры и названия изданий. Не добавляй пояснений. Верни только перевод.",
    messages: [{ role: "user", content: text.slice(0, 6000) }],
  });
}

export const PROJECT_SYSTEM = `Ты помощник новостного приложения, а не общий чат-бот.
Правила:
- Отвечай по-русски.
- Опирайся на переданные новости, найденные материалы и ссылки. Не выдумывай статьи, цитаты и первоисточники.
- Отделяй факт от оценки издания.
- Если данных мало, так и скажи.
- Если просят статьи, возвращай только реально найденные материалы со ссылками и уровнем: научно-популярная, для научного сообщества, простая с примерами.
- Если открытой статьи нет, напиши об этом.
- Не раскрывай ключи API и внутренние настройки.`;
