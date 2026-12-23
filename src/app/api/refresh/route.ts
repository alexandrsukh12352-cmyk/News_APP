import { refuseCrossSite } from "@/lib/guard";
import { refreshFeeds } from "@/lib/pipeline";

export async function POST(request: Request) {
  const blocked = refuseCrossSite(request);
  if (blocked) return blocked;
  const result = await refreshFeeds();
  return Response.json(result);
}
