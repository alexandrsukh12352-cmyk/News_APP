const YANDEX_TILES = "https://tiles.api-maps.yandex.ru/v1/tiles/";

export function yandexMapKey(): string {
  return process.env.MAP_Y?.trim() || "";
}

export function mapConfigResponse(): Response {
  return Response.json({ provider: yandexMapKey() ? "yandex" : "osm" });
}

export async function mapTileResponse(url: URL): Promise<Response> {
  const key = yandexMapKey();
  if (!key) return new Response("Карта Яндекса не подключена", { status: 404 });

  const z = readInt(url.searchParams.get("z"));
  const x = readInt(url.searchParams.get("x"));
  const y = readInt(url.searchParams.get("y"));
  if (z == null || x == null || y == null || z < 0 || z > 20) {
    return new Response("Некорректный тайл", { status: 400 });
  }
  const span = 2 ** z;
  if (x < 0 || y < 0 || x >= span || y >= span) {
    return new Response("Некорректный тайл", { status: 400 });
  }

  const target = new URL(YANDEX_TILES);
  target.searchParams.set("apikey", key);
  target.searchParams.set("lang", "ru_RU");
  target.searchParams.set("x", String(x));
  target.searchParams.set("y", String(y));
  target.searchParams.set("z", String(z));
  target.searchParams.set("l", "map");
  target.searchParams.set("projection", "web_mercator");

  const upstream = await fetch(target, { headers: { Accept: "image/png" } });
  if (!upstream.ok) {
    return new Response("Яндекс не отдал тайл карты", { status: 502 });
  }
  const body = await upstream.arrayBuffer();
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": upstream.headers.get("content-type") || "image/png",
      "Cache-Control": "no-store",
    },
  });
}

function readInt(value: string | null): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  return Number(value);
}
