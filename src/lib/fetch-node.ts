import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";

function bareHost(host: string): string {
  const lower = host.toLowerCase();
  if (lower.startsWith("[") && lower.endsWith("]")) return lower.slice(1, -1);
  return lower;
}

/** Some servers compress even when not asked to. */
function unpack(body: Buffer, encoding: string | undefined): Uint8Array<ArrayBuffer> {
  try {
    if (encoding === "gzip") return new Uint8Array(gunzipSync(body));
    if (encoding === "br") return new Uint8Array(brotliDecompressSync(body));
    if (encoding === "deflate") return new Uint8Array(inflateSync(body));
  } catch {
    // A mislabelled body is passed on as it came.
  }
  return new Uint8Array(body);
}

export async function pinnedFetch(
  raw: string,
  init: RequestInit | undefined,
  timeoutMs: number,
  isPrivateIp: (ip: string) => boolean,
): Promise<Response> {
  const url = new URL(raw);
  const host = bareHost(url.hostname);
  const literal = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":");
  let address = host;
  let family = host.includes(":") ? 6 : 4;
  if (!literal) {
    const resolved = await lookup(host, { all: true });
    if (!resolved.length || resolved.some((item) => isPrivateIp(item.address))) {
      throw new Error("Этот адрес недоступен");
    }
    address = resolved[0].address;
    family = resolved[0].family;
  } else if (isPrivateIp(host)) {
    throw new Error("Этот адрес недоступен");
  }

  const headers: Record<string, string> = { host: url.host };
  new Headers(init?.headers).forEach((value, key) => {
    if (key.toLowerCase() !== "host") headers[key] = value;
  });
  const body = typeof init?.body === "string" ? init.body : undefined;
  const transport = url.protocol === "https:" ? https : http;

  return await new Promise<Response>((resolve, reject) => {
    const request = transport.request(
      {
        host: address,
        family,
        port: url.port || (url.protocol === "https:" ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: init?.method || "GET",
        headers,
        servername: url.protocol === "https:" ? host : undefined,
        timeout: timeoutMs,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        response.on("end", () => {
          const result = new Response(unpack(Buffer.concat(chunks), response.headers["content-encoding"]), {
            status: response.statusCode || 502,
          });
          for (const [key, value] of Object.entries(response.headers)) {
            if (typeof value === "string") result.headers.set(key, value);
            else if (Array.isArray(value)) result.headers.set(key, value.join(", "));
          }
          Object.defineProperty(result, "url", { value: url.toString() });
          resolve(result);
        });
      },
    );
    request.on("timeout", () => {
      request.destroy();
      reject(new Error("Сервер не ответил вовремя"));
    });
    request.on("error", reject);
    if (body) request.write(body);
    request.end();
  });
}
