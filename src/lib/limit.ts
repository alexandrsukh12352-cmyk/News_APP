const hits = new Map<string, number[]>();

export function takeLimit(name: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(name) || []).filter((time) => now - time < windowMs);
  if (recent.length >= max) {
    hits.set(name, recent);
    return false;
  }
  recent.push(now);
  hits.set(name, recent);
  return true;
}

export function limitResponse(message: string): Response {
  return Response.json({ error: message }, { status: 429 });
}
