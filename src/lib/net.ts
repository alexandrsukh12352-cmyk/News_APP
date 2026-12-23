import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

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
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Этот адрес недоступен");
    return url;
  }
  const resolved = await lookup(host, { all: true });
  if (resolved.some((item) => isPrivateIp(item.address))) {
    throw new Error("Этот адрес недоступен");
  }
  return url;
}

export async function fetchText(
  raw: string,
  options?: { timeoutMs?: number; maxBytes?: number; accept?: string },
): Promise<{ url: string; text: string; contentType: string; status: number }> {
  const start = await assertPublicUrl(raw);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 18000);
  try {
    const response = await fetch(start, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (compatible; NewsDesk/1.0; personal news reader)",
        accept: options?.accept ?? "application/rss+xml, application/xml, text/xml, text/html, */*",
      },
    });
    const finalUrl = response.url || start.toString();
    await assertPublicUrl(finalUrl);
    const buffer = Buffer.from(await response.arrayBuffer());
    const max = options?.maxBytes ?? 1_500_000;
    const sliced = buffer.subarray(0, max).toString("utf8");
    return {
      url: finalUrl,
      text: sliced,
      contentType: response.headers.get("content-type") || "",
      status: response.status,
    };
  } finally {
    clearTimeout(timer);
  }
}
