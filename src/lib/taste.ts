import { getSetting, setSetting } from "./db";
import type { HiddenStory } from "./mute";

const KEEP = 200;

export async function hiddenStories(): Promise<HiddenStory[]> {
  const raw = await getSetting("hiddenStories");
  if (raw) {
    try {
      return JSON.parse(raw) as HiddenStory[];
    } catch {
      return [];
    }
  }
  // Older versions kept ids and titles in separate rows.
  let ids: string[] = [];
  try {
    ids = JSON.parse((await getSetting("hiddenIds")) || "[]") as string[];
  } catch {
    ids = [];
  }
  const stories: HiddenStory[] = [];
  for (const id of ids) {
    stories.push({ id, title: (await getSetting(`hiddenTitle:${id}`)) || "Скрытая новость", learn: true });
  }
  if (stories.length) await save(stories);
  return stories;
}

async function save(stories: HiddenStory[]) {
  await setSetting("hiddenStories", JSON.stringify(stories.slice(-KEEP)));
}

export async function learnHiddenEnabled(): Promise<boolean> {
  return (await getSetting("learnHidden")) !== "0";
}

export async function hideCard(id: string, title: string) {
  const stories = await hiddenStories();
  if (stories.some((story) => story.id === id)) return;
  await save([...stories, { id, title: title.slice(0, 180), learn: true }]);
}

export async function restoreCard(id: string) {
  await save((await hiddenStories()).filter((story) => story.id !== id));
}

export async function clearLearning() {
  await save((await hiddenStories()).map((story) => ({ ...story, learn: false })));
}
