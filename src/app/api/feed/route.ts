import { handleApi } from "@/lib/handlers";
import { refuseUnsigned } from "@/lib/viewer";

export async function GET(request: Request) {
  const unsigned = await refuseUnsigned(request);
  if (unsigned) return unsigned;
  return handleApi(request);
}
