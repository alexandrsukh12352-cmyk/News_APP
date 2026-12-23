export function refuseCrossSite(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return Response.json({ error: "Запрос отклонён" }, { status: 403 });
  }
  if (!site) {
    const origin = request.headers.get("origin");
    if (!origin || origin === "null") {
      return Response.json({ error: "Запрос отклонён" }, { status: 403 });
    }
  }
  return null;
}
