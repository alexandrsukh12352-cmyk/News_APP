import {
  deleteSource,
  listSources,
  publicSettings,
  saveSource,
  setSetting,
} from "@/lib/db";
import { refuseCrossSite } from "@/lib/guard";
import { assertPublicUrl } from "@/lib/net";
import type { SourceDef } from "@/lib/types";
import { hashId } from "@/lib/text";

export async function GET() {
  return Response.json(publicSettings());
}

export async function POST(request: Request) {
  const blocked = refuseCrossSite(request);
  if (blocked) return blocked;
  const body = (await request.json()) as {
    provider?: string;
    baseUrl?: string;
    model?: string;
    apiKey?: string;
    aiButton?: string;
    refreshMinutes?: number;
    attentionEnabled?: boolean;
    sources?: { id: string; enabled: boolean }[];
    addSource?: { name: string; feedUrl: string };
    removeSourceId?: string;
  };

  if (body.provider) setSetting("provider", body.provider);
  if (body.baseUrl !== undefined) {
    if (body.baseUrl) await assertPublicUrl(body.baseUrl);
    setSetting("baseUrl", body.baseUrl);
  }
  if (body.model) setSetting("model", body.model.slice(0, 80));
  if (body.apiKey) setSetting("apiKey", body.apiKey.trim());
  if (body.aiButton) setSetting("aiButton", body.aiButton);
  if (body.refreshMinutes) {
    setSetting("refreshMinutes", String(Math.min(180, Math.max(5, body.refreshMinutes))));
  }
  if (typeof body.attentionEnabled === "boolean") {
    setSetting("attentionEnabled", body.attentionEnabled ? "1" : "0");
  }
  if (body.sources) {
    const current = listSources();
    for (const patch of body.sources) {
      const source = current.find((item) => item.id === patch.id);
      if (source) saveSource({ ...source, enabled: patch.enabled });
    }
  }
  if (body.addSource?.name && body.addSource.feedUrl) {
    await assertPublicUrl(body.addSource.feedUrl);
    const source: SourceDef = {
      id: `custom-${hashId(body.addSource.feedUrl)}`,
      name: body.addSource.name.slice(0, 60),
      feedUrl: body.addSource.feedUrl,
      homepage: body.addSource.feedUrl,
      language: "mixed",
      kind: "news",
      enabled: true,
      builtin: false,
    };
    saveSource(source);
  }
  if (body.removeSourceId) {
    const source = listSources().find((item) => item.id === body.removeSourceId);
    if (source && !source.builtin) deleteSource(source.id);
  }

  return Response.json(publicSettings());
}
