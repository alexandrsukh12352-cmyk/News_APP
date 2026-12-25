const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal"]);

function bareHost(host: string): string {
  const lower = host.toLowerCase();
  if (lower.startsWith("[") && lower.endsWith("]")) return lower.slice(1, -1);
  return lower;
}

function mappedIpv4(ip: string): string | null {
  const dotted = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted) return dotted[1];
  const hex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (!hex) return null;
  const hi = Number.parseInt(hex[1], 16);
  const lo = Number.parseInt(hex[2], 16);
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateIp(raw: string): boolean {
  const ip = bareHost(raw);
  const mapped = mappedIpv4(ip);
  if (mapped) return isPrivateIpv4(mapped);
  if (ip.includes(".")) return isPrivateIpv4(ip);
  if (ip === "::" || ip === "::1") return true;
  const first = Number.parseInt(ip.split(":")[0] || "0", 16);
  if (!Number.isFinite(first)) return false;
  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  return false;
}

function ipVersion(host: string): number {
  const bare = bareHost(host);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(bare)) return 4;
  if (bare.includes(":")) return 6;
  return 0;
}

function nativeHttp():
  | {
      request: (options: {
        url: string;
        method?: string;
        headers?: Record<string, string>;
        data?: string;
        responseType?: string;
        connectTimeout?: number;
        readTimeout?: number;
      }) => Promise<{ status: number; data: unknown; url?: string; headers?: Record<string, string> }>;
    }
  | null {
  if (typeof window === "undefined") return null;
  const capacitor = (
    window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        Plugins?: { CapacitorHttp?: unknown };
      };
    }
  ).Capacitor;
  if (!capacitor?.isNativePlatform?.()) return null;
  return (capacitor.Plugins?.CapacitorHttp as ReturnType<typeof nativeHttp>) ?? null;
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const raw = atob(value.replace(/\s+/g, ""));
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

/** Some Russian feeds are still windows-1251, so the declared encoding matters. */
export function decodeText(bytes: Uint8Array, contentType: string): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const declared =
    contentType.match(/charset=["']?([\w-]+)/i)?.[1] ||
    head.match(/<\?xml[^>]*encoding=["']([\w-]+)["']/i)?.[1] ||
    head.match(/<meta[^>]*charset=["']?([\w-]+)/i)?.[1] ||
    "utf-8";
  try {
    return new TextDecoder(declared).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

export async function outboundFetch(
  url: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<Response> {
  const timeoutMs = init?.timeoutMs ?? 18000;
  const http = nativeHttp();
  if (http) {
    const headers: Record<string, string> = {};
    const source = new Headers(init?.headers);
    source.forEach((value, key) => {
      headers[key] = value;
    });
    const result = await http.request({
      url,
      method: init?.method || "GET",
      headers,
      data: typeof init?.body === "string" ? init.body : undefined,
      // Android returns raw bytes as base64, except for JSON and error pages.
      responseType: "arraybuffer",
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    const type =
      Object.entries(result.headers || {}).find(([name]) => name.toLowerCase() === "content-type")?.[1] || "";
    const binary = typeof result.data === "string" && result.status < 400 && !/application\/json/i.test(type);
    const body = binary
      ? fromBase64(result.data as string)
      : typeof result.data === "string"
        ? result.data
        : JSON.stringify(result.data ?? "");
    const response = new Response(body, {
      status: result.status,
      headers: type ? { "content-type": binary ? type : "application/json; charset=utf-8" } : undefined,
    });
    Object.defineProperty(response, "url", { value: result.url || url });
    return response;
  }

  if (typeof window === "undefined") {
    const { pinnedFetch } = await import("@/lib/fetch-node");
    return pinnedFetch(url, init, timeoutMs, isPrivateIp);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: init?.signal ?? controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Некорректный адрес");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Разрешены только http и https");
  }
  const host = bareHost(url.hostname);
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".local") || host.endsWith(".localhost")) {
    throw new Error("Этот адрес недоступен");
  }
  if (ipVersion(host)) {
    if (isPrivateIp(host)) throw new Error("Этот адрес недоступен");
    return url;
  }
  if (typeof window === "undefined") {
    const { hostResolvesPrivate } = await import("@/lib/dns-node");
    if (await hostResolvesPrivate(host, isPrivateIp)) {
      throw new Error("Этот адрес недоступен");
    }
  }
  return url;
}

export async function fetchText(
  raw: string,
  options?: { timeoutMs?: number; maxBytes?: number; accept?: string },
): Promise<{ url: string; text: string; contentType: string; status: number }> {
  let current = raw;
  let response: Response | null = null;
  let finalUrl = raw;
  for (let hop = 0; hop < 5; hop += 1) {
    const start = await assertPublicUrl(current);
    response = await outboundFetch(start.toString(), {
      redirect: "manual",
      timeoutMs: options?.timeoutMs ?? 18000,
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; NewsDesk/1.0; personal news reader)",
        accept: options?.accept ?? "application/rss+xml, application/xml, text/xml, text/html, */*",
      },
    });
    finalUrl = response.url || start.toString();
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Переход по адресу недоступен");
      current = new URL(location, start).toString();
      continue;
    }
    await assertPublicUrl(finalUrl);
    break;
  }
  if (!response) throw new Error("Не удалось открыть адрес");
  if (response.status >= 300 && response.status < 400) {
    throw new Error("Слишком много переходов по адресу");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const max = options?.maxBytes ?? 1_500_000;
  const sliced = decodeText(bytes.subarray(0, max), response.headers.get("content-type") || "");
  return {
    url: finalUrl,
    text: sliced,
    contentType: response.headers.get("content-type") || "",
    status: response.status,
  };
}
