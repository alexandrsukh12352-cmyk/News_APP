import { refuseCrossSite } from "@/lib/guard";
import { handleApi } from "@/lib/handlers";

export async function POST(request: Request) {
  const blocked = refuseCrossSite(request);
  if (blocked) return blocked;
  return handleApi(request);
}
