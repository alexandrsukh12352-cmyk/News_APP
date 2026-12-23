import { refuseCrossSite } from "@/lib/guard";
import { handleApi } from "@/lib/handlers";
import { refuseUnsigned } from "@/lib/viewer";

export async function GET(request: Request) {
  const unsigned = await refuseUnsigned(request);
  if (unsigned) return unsigned;
  return handleApi(request);
}

export async function POST(request: Request) {
  const unsigned = await refuseUnsigned(request);
  if (unsigned) return unsigned;
  const blocked = refuseCrossSite(request);
  if (blocked) return blocked;
  return handleApi(request);
}

export async function DELETE(request: Request) {
  const unsigned = await refuseUnsigned(request);
  if (unsigned) return unsigned;
  const blocked = refuseCrossSite(request);
  if (blocked) return blocked;
  return handleApi(request);
}
