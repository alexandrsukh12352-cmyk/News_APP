import { requireIdentity } from "../../cursor/identity";

export async function refuseUnsigned(request: Request): Promise<Response | null> {
  const viewer = await requireIdentity(request);
  if (viewer instanceof Response) return viewer;
  return null;
}
