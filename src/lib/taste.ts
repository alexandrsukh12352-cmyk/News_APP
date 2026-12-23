import { getSetting, setSetting } from "./db";

const STOP = new Set([
  "после",
  "который",
  "которые",
  "также",
  "этого",
  "будет",
  "может",
  "более",
  "через",
  "своих",
  "новости",
  "сообщил",
  "заявил",
  "ученые",
  "учёные",
  "ученых",
  "исследователи",
  "исследование",
  "исследования",
  "новый",
  "новая",
  "новые",
  "нового",
  "сообщили",
  "рассказали",
  "about",
  "after",
  "their",
  "which",
  "would",
  "could",
  "scientists",
  "researchers",
]);

export function tasteTokens(text: string): string[] {
  return [...new Set(
    text
      .toLowerCase()
      .replace(/[^a-zа-яё0-9\s-]/gi, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 5 && !STOP.has(word)),
  )].slice(0, 12);
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  const raw = await getSetting(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function hiddenIds(): Promise<string[]> {
  return readJson<string[]>("hiddenIds", []);
}

export async function muteTokens(): Promise<Record<string, number>> {
  return readJson<Record<string, number>>("muteTokens", {});
}

export async function muteTags(): Promise<Record<string, number>> {
  return readJson<Record<string, number>>("muteTags", {});
}

export async function learnHiddenEnabled(): Promise<boolean> {
  return (await getSetting("learnHidden")) !== "0";
}

export async function hideCard(id: string, title: string, summary: string, tags: string[] = []) {
  const ids = await hiddenIds();
  if (ids.includes(id)) return;
  ids.push(id);
  const kept = ids.slice(-200);
  for (const dropped of ids.slice(0, Math.max(0, ids.length - kept.length))) {
    await setSetting(`hiddenTitle:${dropped}`, "");
    await setSetting(`hiddenTokens:${dropped}`, "");
    await setSetting(`hiddenTags:${dropped}`, "");
  }
  await setSetting("hiddenIds", JSON.stringify(kept));
  const learned = tasteTokens(`${title} ${summary}`);
  const tokens = await muteTokens();
  for (const token of learned) {
    tokens[token] = (tokens[token] || 0) + 1;
  }
  const ranked = Object.entries(tokens).sort((a, b) => b[1] - a[1]).slice(0, 400);
  for (const key of Object.keys(tokens)) delete tokens[key];
  for (const [key, count] of ranked) tokens[key] = count;
  const learnedTags = [...new Set(tags)].slice(0, 4);
  const tagCounts = await muteTags();
  for (const tag of learnedTags) {
    tagCounts[tag] = (tagCounts[tag] || 0) + 1;
  }
  await setSetting("muteTokens", JSON.stringify(tokens));
  await setSetting("muteTags", JSON.stringify(tagCounts));
  await setSetting(`hiddenTitle:${id}`, title.slice(0, 140));
  await setSetting(`hiddenTokens:${id}`, JSON.stringify(learned));
  await setSetting(`hiddenTags:${id}`, JSON.stringify(learnedTags));
}

export async function restoreCard(id: string) {
  const current = await hiddenIds();
  if (!current.includes(id)) return;
  await setSetting("hiddenIds", JSON.stringify(current.filter((item) => item !== id)));
  const learned = await readJson<string[]>(`hiddenTokens:${id}`, []);
  const tokens = await muteTokens();
  for (const token of learned) {
    const next = (tokens[token] || 0) - 1;
    if (next > 0) tokens[token] = next;
    else delete tokens[token];
  }
  const learnedTags = await readJson<string[]>(`hiddenTags:${id}`, []);
  const tagCounts = await muteTags();
  for (const tag of learnedTags) {
    const next = (tagCounts[tag] || 0) - 1;
    if (next > 0) tagCounts[tag] = next;
    else delete tagCounts[tag];
  }
  await setSetting("muteTokens", JSON.stringify(tokens));
  await setSetting("muteTags", JSON.stringify(tagCounts));
  await setSetting(`hiddenTokens:${id}`, "");
  await setSetting(`hiddenTags:${id}`, "");
}

export function looksMuted(
  text: string,
  tokens: Record<string, number>,
  tags: string[] = [],
  hiddenTags: Record<string, number> = {},
): boolean {
  if (tags.includes("theory") && (hiddenTags.engineering || 0) >= 2 && !(hiddenTags.theory || 0)) {
    return false;
  }
  const words = tasteTokens(text);
  const hits = words.filter((word) => (tokens[word] || 0) > 0);
  return hits.length >= 2;
}
