import { refuseCrossSite } from "@/lib/guard";
import { refreshFeeds } from "@/lib/pipeline";

export async function POST(request: Request) {
  const blocked = refuseCrossSite(request);
  if (blocked) return blocked;
  try {
    const result = await refreshFeeds();
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Обновить ленту не удалось";
    return Response.json({ error: message }, { status: 500 });
  }
}
