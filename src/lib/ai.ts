import { publicSettings, secretKey } from "./db";
import { assertPublicUrl, outboundFetch } from "./net";
import { toParagraphs } from "./text";
import type { Complexity, ProviderId, TokenUsage } from "./types";

export class MissingKeyError extends Error {
  constructor() {
    super("Сначала укажите ключ API в настройках.");
  }
}

function endpoint(provider: ProviderId): string {
  if (provider === "openai" || provider === "custom") return "https://api.openai.com/v1";
  if (provider === "xai") return "https://api.x.ai/v1";
  if (provider === "openrouter") return "https://openrouter.ai/api/v1";
  if (provider === "google") return "https://generativelanguage.googleapis.com/v1beta/openai";
  if (provider === "anthropic") return "https://api.anthropic.com/v1";
  if (provider === "deepseek") return "https://api.deepseek.com";
  return "https://api.openai.com/v1";
}

function inferProvider(key: string, configured: ProviderId): ProviderId {
  if (configured !== "openai") return configured;
  // DeepSeek keys are "sk-" and 32 hex digits; older installs saved them under OpenAI.
  if (/^sk-[0-9a-f]{32}$/.test(key)) return "deepseek";
  if (key.startsWith("xai-")) return "xai";
  if (key.startsWith("sk-ant-")) return "anthropic";
  if (key.startsWith("sk-or-")) return "openrouter";
  return configured;
}

function modelFor(provider: ProviderId, model: string): string {
  if (provider === "xai" && model.startsWith("gpt-")) return "grok-3-mini";
  if (provider === "anthropic" && model.startsWith("gpt-")) return "claude-sonnet-4-5";
  if (provider === "google" && model.startsWith("gpt-")) return "gemini-2.5-flash";
  if (provider === "deepseek") {
    const current = model.trim();
    if (!current || current.startsWith("gpt-") || current === "deepseek-chat" || current === "deepseek-reasoner" || current === "deepseek-v4-flash") {
      return "deepseek-flash";
    }
  }
  return model;
}

function cleanKey(key: string): string {
  return key.trim().replace(/^Bearer\s+/i, "").replace(/^["']|["']$/g, "").trim();
}

function providerName(provider: ProviderId): string {
  if (provider === "deepseek") return "DeepSeek";
  if (provider === "openai" || provider === "custom") return "OpenAI";
  if (provider === "anthropic") return "Anthropic";
  if (provider === "google") return "Google";
  if (provider === "xai") return "xAI";
  if (provider === "openrouter") return "OpenRouter";
  return "Сервис ИИ";
}

function providerError(provider: ProviderId, status: number, message: string): string {
  if (status === 401 || status === 403) {
    const hint =
      provider === "openai" || provider === "custom"
        ? " Если ключ от DeepSeek, выберите DeepSeek в настройках."
        : "";
    return `${providerName(provider)} не принял ключ API.${hint}`;
  }
  if (status === 402) return `На счёте ${providerName(provider)} не хватает средств.`;
  if (/model/i.test(message) && (status === 400 || status === 404 || status === 422)) {
    return `${providerName(provider)} не принял модель. Для DeepSeek укажите deepseek-flash.`;
  }
  return message || "Модель не ответила";
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function usageOf(prompt: number, completion: number): TokenUsage {
  return { prompt, completion, total: prompt + completion };
}

export function contextLimitFor(model: string): number {
  const name = model.toLowerCase();
  if (name.includes("deepseek")) return 128_000;
  if (name.includes("claude")) return 200_000;
  if (name.includes("gemini")) return 1_000_000;
  if (name.includes("gpt-4.1") || name.includes("gpt-5")) return 1_000_000;
  if (name.includes("grok")) return 131_072;
  return 128_000;
}

export async function readProviderBalance(): Promise<string> {
  const settings = await publicSettings();
  const key = cleanKey(await secretKey());
  if (!key) return "";
  const provider = inferProvider(key, settings.provider);
  if (provider !== "deepseek") return "";
  try {
    const target = await assertPublicUrl("https://api.deepseek.com/user/balance");
    const response = await outboundFetch(target.toString(), {
      headers: { authorization: `Bearer ${key}` },
    });
    if (!response.ok) return "";
    const data = (await response.json()) as {
      balance_infos?: { currency?: string; total_balance?: string }[];
    };
    const info = data.balance_infos?.[0];
    if (!info?.total_balance) return "";
    return `${info.total_balance} ${info.currency || ""}`.trim();
  } catch {
    return "";
  }
}

export async function completeChat(options: {
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  complexity?: Complexity;
  model?: string;
  maxTokens?: number;
}): Promise<string> {
  return (await completeChatResult(options)).text;
}

export async function completeChatResult(options: {
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  complexity?: Complexity;
  model?: string;
  maxTokens?: number;
}): Promise<{ text: string; usage: TokenUsage; model: string }> {
  const settings = await publicSettings();
  const key = cleanKey(await secretKey());
  if (!key) throw new MissingKeyError();
  const provider = inferProvider(key, settings.provider);
  const model = modelFor(provider, options.model || settings.model);
  const temperature =
    options.complexity === "brief" ? 0.2 : options.complexity === "deep" ? 0.4 : 0.3;
  const maxTokens =
    options.maxTokens ??
    (options.complexity === "brief" ? 500 : options.complexity === "deep" ? 2200 : 1200);
  const promptGuess = estimateTokens(`${options.system}\n${options.messages.map((item) => item.content).join("\n")}`);

  if (provider === "anthropic") {
    const target = await assertPublicUrl(`${endpoint("anthropic")}/messages`);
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
      usage?: { input_tokens?: number; output_tokens?: number };
      error?: { message?: string };
    };
    if (!response.ok) {
      throw new Error(providerError("anthropic", response.status, data.error?.message || ""));
    }
    const text = data.content?.map((part) => part.text || "").join("\n").trim() || "";
    return {
      text,
      model,
      usage: usageOf(data.usage?.input_tokens || promptGuess, data.usage?.output_tokens || estimateTokens(text)),
    };
  }

  const target = await assertPublicUrl(`${endpoint(provider)}/chat/completions`);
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
      ...(provider === "deepseek" ? { thinking: { type: "disabled" } } : {}),
    }),
  });
  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(providerError(provider, response.status, data.error?.message || ""));
  }
  const text = data.choices?.[0]?.message?.content?.trim() || "";
  return {
    text,
    model,
    usage: usageOf(data.usage?.prompt_tokens || promptGuess, data.usage?.completion_tokens || estimateTokens(text)),
  };
}

const TRANSLATE_CHUNK = 2400;

/** Whole paragraphs per request, so a long article is neither cut off nor merged into one block. */
export function translationChunks(text: string): string[] {
  const chunks: string[] = [];
  for (const paragraph of toParagraphs(text)) {
    const last = chunks.length - 1;
    if (last >= 0 && chunks[last].length + paragraph.length < TRANSLATE_CHUNK) chunks[last] += `\n\n${paragraph}`;
    else chunks.push(paragraph);
  }
  return chunks;
}

export async function translateToRussian(text: string): Promise<string> {
  if (!text.trim()) return text;
  const parts = await Promise.all(
    translationChunks(text).map((chunk) =>
      completeChat({
        complexity: "brief",
        maxTokens: 400 + chunk.length,
        system:
          "Ты переводчик новостного приложения. Переведи текст на русский язык живым новостным языком, без кальки. Сохрани имена, цифры, названия изданий и деление на абзацы. Не сокращай, не добавляй пояснений. Верни только перевод.",
        messages: [{ role: "user", content: chunk }],
      }),
    ),
  );
  if (parts.some((part) => !part)) throw new Error("Модель вернула пустой перевод.");
  return parts.join("\n\n");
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
