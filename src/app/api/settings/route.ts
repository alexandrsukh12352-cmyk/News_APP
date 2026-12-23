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
  try {
    return Response.json(await publicSettings());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Настройки не загрузились";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const blocked = refuseCrossSite(request);
  if (blocked) return blocked;
  try {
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

    if (body.provider) await setSetting("provider", body.provider);
    if (body.baseUrl !== undefined) {
      if (body.baseUrl) await assertPublicUrl(body.baseUrl);
      await setSetting("baseUrl", body.baseUrl);
    }
    if (body.model) await setSetting("model", body.model.slice(0, 80));
    if (body.apiKey) await setSetting("apiKey", body.apiKey.trim());
    if (body.aiButton) await setSetting("aiButton", body.aiButton);
    if (body.refreshMinutes) {
      await setSetting(
        "refreshMinutes",
        String(Math.min(180, Math.max(5, body.refreshMinutes))),
      );
    }
    if (typeof body.attentionEnabled === "boolean") {
      await setSetting("attentionEnabled", body.attentionEnabled ? "1" : "0");
    }
    if (body.sources) {
      const current = await listSources();
      for (const patch of body.sources) {
        const source = current.find((item) => item.id === patch.id);
        if (source) await saveSource({ ...source, enabled: patch.enabled });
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
      await saveSource(source);
    }
    if (body.removeSourceId) {
      const source = (await listSources()).find((item) => item.id === body.removeSourceId);
      if (source && !source.builtin) await deleteSource(source.id);
    }

    return Response.json(await publicSettings());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Не удалось сохранить настройки";
    return Response.json({ error: message }, { status: 500 });
  }
}
