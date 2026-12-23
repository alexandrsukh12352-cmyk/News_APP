const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal"]);

function isPrivateIp(ip: string): boolean {
  if (ip === "127.0.0.1" || ip === "::1" || ip === "0.0.0.0") return true;
  if (ip.startsWith("10.") || ip.startsWith("192.168.") || ip.startsWith("169.254.")) {
    return true;
  }
  const parts = ip.split(".").map(Number);
  if (parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) {
    return true;
  }
  if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80")) return true;
  return false;
}

function ipVersion(host: string): number {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return 4;
  if (host.includes(":")) return 6;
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
      responseType: "text",
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    const body = typeof result.data === "string" ? result.data : JSON.stringify(result.data ?? "");
    const response = new Response(body, { status: result.status });
    Object.defineProperty(response, "url", { value: result.url || url });
    return response;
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
  const host = url.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host) || host.endsWith(".local")) {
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
  const start = await assertPublicUrl(raw);
  const response = await outboundFetch(start.toString(), {
    redirect: "follow",
    timeoutMs: options?.timeoutMs ?? 18000,
    headers: {
      "user-agent": "Mozilla/5.0 (compatible; NewsDesk/1.0; personal news reader)",
      accept: options?.accept ?? "application/rss+xml, application/xml, text/xml, text/html, */*",
    },
  });
  const finalUrl = response.url || start.toString();
  await assertPublicUrl(finalUrl);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const max = options?.maxBytes ?? 1_500_000;
  const sliced = new TextDecoder().decode(bytes.subarray(0, max));
  return {
    url: finalUrl,
    text: sliced,
    contentType: response.headers.get("content-type") || "",
    status: response.status,
  };
}
