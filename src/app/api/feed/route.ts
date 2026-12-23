import { handleApi } from "@/lib/handlers";

export async function GET(request: Request) {
  return handleApi(request);
}
